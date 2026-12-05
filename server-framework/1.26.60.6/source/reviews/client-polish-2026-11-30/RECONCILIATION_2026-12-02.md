# C1–C9 reconciliation (review agent B, 2026-12-02)

Report-only. Candidate source checked: `/Users/lraicu/minecraft-native/1.26.60.6/claude-agent-B/server-framework/1.26.60.6/source`, shortened below to `econ/` = `server-addons/economy`, `compat/` = `server-addons/compatibility`, `lc/` = `compat/vendor/landclaim/scripts`.
Specs: `reviews/client-polish-2026-11-30/{PLAN,AFTER_DEVICE_TESTING_TODO,CLIENT_CHECKLIST,MENU_COVERAGE,TEAMS_CLAIMS_REWARDS}.md` and `CLAUDE_POST_DEVICE_HANDOFF.md` §"Gameplay, claims and menus".
No source edits in the clone and no Docker, native or BDS scripts. The only files written are under `out/`.

Status key: **DONE+TESTED** = implemented, with an automated test of the behaviour. **DONE-UNTESTED** = implemented, with no automated test found. **PARTIAL** = part of the spec is missing. **MISSING** = not implemented. **DEVICE-ONLY** = only a client or two-player check remains.

## Commands run and results

| Command (cwd) | Result |
|---|---|
| `node tools/check.mjs test` (econ/) | core_check 828/828 passed. runtime, bank and gameplay node:test: 1232/1232 passed. `competitive_qualification_test.py`: 19 OK. `qualification_test.py`: 17 ran, **3 errors** (setUpClass in TestDistVerificationCli, TestNegativeMutations and TestPackagingDeterminismAndSafety). Each raised `packager.py:649 'Compiled runtime lacks current competitive capability gates; rebuild before packaging'`. The runner then aborted (EXIT 1). Log: `out/economy_test.log` |
| `node tests/packaging/run_tests.mjs` (econ/, run separately because of the abort) | 21/21 PASS. Log: `out/packaging_run_tests.log` |
| `node tools/gameplay_check.mjs` (econ/) | label boundary checks OK, 715/715 pass, EXIT 0. Log: `out/gameplay_test.log` |
| `node check.mjs` (compat/) | 324/324 pass, EXIT 0. Log: `out/compat_test.log` |
| `python3 -B out/menu_coverage/run_against_clone.py` | Copied `menu_coverage.py` and `menu_coverage_test.py` with `mc.SOURCE` overridden to the clone. Test 3 reads A1 blob `e0c0cfc9…` read-only from the primary repo's git. **3/3 OK.** Totals: helper 113, direct action/message 60, native input 54. Output: `out/menu_coverage/clone_menu_coverage.json` |
| `node check.mjs` on a patched copy `out/work/compatibility` | 325/325 pass, including the new test. Log: `out/compat_patched_test.log` |
| `node --test out/probes/tests/legacy_name_squat_probe.test.mjs` (against the clone's unpatched `team-bases.js`) | 2/2 pass. Both probes confirm the current behaviour described in gaps G1 and G2. |

I did not rebuild `economy_bp/scripts/main.js` because it is a tracked build output. The qualification_test errors are therefore unresolved here. The 14:46 bundle predates the current competitive-capability proof. This is a packaging/native issue and outside this scope.

## Item table

### C2 profiles · C3 Ready to collect and Start here
| Item | Status | Evidence | Gap |
|---|---|---|---|
| Player and team profile (read-only, public fields, own hunts only) | DONE+TESTED | `econ/src/gameplay/profiles_ui.ts:35-91`. Test `financial_gameplay_test.ts:87` "player and team profiles read existing records, with private hunts visible only to their owner" checks that the ledger generation is unchanged and that `acceptedHunts` throws for another viewer. | No test covers long names, the paged view or a team with no stats. "Team wealth all time" is shown as "Highest weekly closing wealth". That is an interpretation of the spec. |
| Advancements count through the bridge, shown as "Unavailable" when unread | DONE+TESTED | `profile_progress.ts` (12-tick timeout, validated reply). Vendor side: `compat/vendor/advancements/scripts/profile-progress.js` with `compat/tests/advancements_profile_test.mjs` | — |
| Entry points: `!profile`, Teams "My profile", card "My profile", standings rows | DONE (row taps untested) | `financial_gameplay.ts:761,777` (Slayer/Glory), `leaderboard_ui.ts:187` (Wealth), `teams_ui.ts:196,311`, `card_ui.ts:89,110` | Only `!profile` is exercised by a test. |
| Ready to collect (earnings, recovery, requests, auction, caches, trophies) | DONE+TESTED | `ready_to_collect.ts:17-72`, wired from `teller_ui.ts:139` and `card_ui.ts:109`. Test `financial_gameplay_test.ts:133` | The test covers only the auction row and a remote winner. |
| Start here (one-time, `!help` reopens, busy retry) | DONE+TESTED | `start_guide.ts`, `index.ts:105` (initialSpawn), `chat_and_commands.ts:487-490`. Test `financial_gameplay_test.ts:112` | — |

### Weekly awards, tax-free weeks and fee sharing (C6.10, C6.16)
| Item | Status | Evidence | Gap |
|---|---|---|---|
| Four awards with every tied winner at freeze | DONE+TESTED | `weekly_competition.ts:288-300` (`best()` keeps ties). Tests `evening_coordinator_test.ts:188` (tied titles) and `:222` (tied teams) | — |
| Frozen results screen lists all four categories | DONE-UNTESTED | `teams_ui.ts:180-186` adds Top Merchant and Top Hunter rows. The wall says "Use !crowns for all ties" (`bank_wall_screens.ts:35`). | No UI test asserts the Merchant and Hunter rows. |
| Tax-free following week for frozen members | DONE+TESTED | `sellerTaxExempt` `weekly_competition.ts:54`, used in `engine.ts:2260`. Test `evening_coordinator_test.ts:200` checks `end-1` and `end` and survives cold load. | — |
| 10% fee share, equal split, join-order remainder, Treasury shortfall | DONE+TESTED | `weekly_competition.ts:304-315`, `weekly_fees.ts:40-43`. Tests at `:200` ({due:9,paid:6,shortfall:3}) and `:222` | **Decision to confirm:** the source also excludes `templatePurchase` from the share and includes `crownPeek`. PLAN C6.16 excludes only lottery tickets. |
| Weekly fee tally by source, unknown source refused, 8-week history | DONE+TESTED | `weekly_fees.ts` (prune at 7 weeks back), `fee_router.ts:9`. Test `weekly_fees_test.ts:6`. Operator view: `staff_reserve_setup.ts:24` | — |

### Teams: membership, leadership, grace, reclaim, legacy ownership, rename (C6.1–9, 14)
| Item | Status | Evidence | Gap |
|---|---|---|---|
| Join or apply names the house, 24 h grace, reminder, lapse | DONE+TESTED | `team_bases.ts:33-45`, `teams_ui.ts:71-77` (published/private and the "both slots occupied" text), reminder in `team_base_bridge.ts:120-133`, lapse in `lc/team-bases.js:101-104`. Tests: `teams_test.ts:115`, `compat/tests/team_bases.test.js:78` | The reminder (day and hour) has no automated test. |
| Reclaim once by the joiner or by an officer; capacity; starts private | DONE+TESTED | `teams.ts:169-192`, `lc/team-bases.js:94-99`. Tests `teams_test.ts:115`, `team_bases.test.js:87` | — |
| Only owner or officer creates team bases | DONE-UNTESTED | `lc/protection-manager.js` `scope.team&&!scope.manager` refusal and a recheck in `confirmBaseSelection` | No Land Claim test for a member refused at creation. |
| 14-day takeover, no-officer fallback, returning owner, operator transfer | DONE+TESTED | `teams.ts:302-338`, `teams_ui.ts:290-291`. Tests `teams_test.ts:166-195` | — |
| Notices online and offline; 7-day expiry; cancel other applications; withdraw; stale-consent recheck | DONE+TESTED | `teams_ui.ts:18-30`, `teams.ts:17,146,267-285`. Tests `teams_test.ts:103,152,196` | — |
| Busy retry for `!teams` | DONE (choose only) | `teams_ui.ts:40-47` retries 10× at 10 ticks. | `confirm` and `text` treat a busy reply as cancel. Minor. |
| Legacy `name:` claims move to the player ID; ambiguous cases left to an operator | PARTIAL | `team_base_bridge.ts:71-77` sets `legacy|` only for a unique, matching display name. Migration happens in `lc/team-bases.js:105-111`. Test `team_bases.test.js:95` | **G1:** until migration, `soloOwner` grants owner rights by name alone (`lc/team-bases.js:137`). Probe 1 shows that a different registered player who now uses that gamertag gets `ownsBase`/`mayUseBase` = true. CLIENT_CHECKLIST line 230 expects no inheritance. The current test at `team_bases.test.js:30` asserts name access "until adoption", so this is a design decision, not an oversight. |
| Account rename (stable ID for access and logout protection) | DONE+TESTED | `lc/team-bases.js:137,157-166`. Test `team_bases.test.js:107`. Economy display name is updated in `platform.ts:179`. | **G2:** labels are not updated. `claim.owner` is only rewritten on transfer (`lc/ui-main.js:199`). `baseOwnerLabel`, the directory "Owner:" line, the entry HUD and the wall label for an offline owner keep the old gamertag (probe 2). Patch drafted: P1. |
| Server Card rename and Teams, Land claims and Bounties buttons; `!help` | DONE+TESTED | `community_links.ts`, `card_ui.ts:87-91`, teller `...communityLinks`, lang `Server Card`. Test `menu_test.ts:97` | Land claims opens through `player.runCommand('scriptevent nasa:claims')`. No test covers this, so it must be checked with a non-operator on a device (checklist line 221). |
| Text test for numbers glued to words | DONE+TESTED (narrower than spec) | `menu_test.ts:97-113` | It uses a word list rather than "any digit next to a letter" and does not scan vendor packs. |

### Combat, bounty and arena (C4 v2, C8)
| Item | Status | Evidence | Gap |
|---|---|---|---|
| Counter window of 60 s after the last hunter hit, HUD for both sides, hunter logout counts | DONE+TESTED (core) | `combat_encounters.ts:7-8`, `combat_services.ts:368,398`, HUD `financial_gameplay.ts:654-655`, `combat_log_departures.ts:33`. Covered by the 715 gameplay and 828 core tests (combat suites) | Not traced test-by-test against the PLAN list (59 s / 60 s and so on). HUD overlap with VCMC is device-only. |
| Bounties button on the card | DONE | `community_links.ts:7` | — |
| Colosseum attendant: one actor, restored, tap opens the menu | DONE+TESTED | `runtime/arena_attendant.ts`, entity has pushable, damage_sensor and interact. Test `gazebo_host_test.ts:77` | Tapping to open the menu and controller use are device-only. |

### C4 Land Claim preview and published-claims directory
| Item | Status | Evidence | Gap |
|---|---|---|---|
| Private, light preview: per-player particles, 32 nearest points, 8 per tick, 3 rounds, superseded by a new preview, walking height | DONE+TESTED | `lc/utils.js:56-71`. Tests `vendor/landclaim/tests/ui.test.js:259,291` | — |
| Directory: 6 rows per page, server filter, private and reclaim-pending hidden, revoked on withdrawal, returns to the same page | DONE+TESTED | `lc/ui-main.js:528-548`. Tests `ui.test.js:81,113,268,277` | — |
| Team base Publish/Unpublish; reclaimed base starts private | DONE+TESTED | `lc/ui-main.js:96-110`. Test `team_bases.test.js:87` | — |
| Rename shown in directory and on wall | PARTIAL | Claim name is read live. | Owner name goes stale after an account rename (G2). |
| Overlap | DONE-UNTESTED | `lc/protection-manager.js:458-467` and the recheck in `confirmBaseSelection` | **G3:** the pre-check allows vertical separation (`baseY`) but the confirm check refuses any XZ overlap. The player is shown a confirm screen and then refused. No player-overlap test exists. |
| One wall label per published base, solo owner or team name | DONE+TESTED | `lc/team-bases.js:177-201`. Test `team_bases.test.js:116` | Same stale-name issue (G2). Dots and the overlay are map wall work, outside this scope. |

### Stalls, bundles and the shelf (C5, C9.5–9.9)
| Item | Status | Evidence | Gap |
|---|---|---|---|
| Bundle: up to 6 stacks, one price, exact review, Back keeps the selection, close takes nothing | DONE+TESTED | `market_owner_ui.ts:34-121`. Tests `market_owner_ui_test.ts:18,21,24,37` | Closing the Set-price modal cancels the whole flow. Only the Confirm screen offers Back. |
| Base-price checkout; legacy discounted listings still load | DONE+TESTED | Tests `catalog_checkout_test.ts:24`, `market_listing_test.ts:10`, `pack_listing_test.ts:38`. No quantity-offer UI remains in `src/gameplay`. | — |
| Template delete and refund, old sale-history restock, restock cap | DONE+TESTED | Tests `restock_engine_test.ts:105,120`, `catalog_restock_test.ts:38,62`, `restock_gateway_test.ts:48` | — |
| Self-serve opening fee, races, rollback, foreclosure, storage limits | DONE+TESTED | Tests `stall_placement_test.ts:27-80`, `stall_selection_test.ts:18-36`, `restock_custody_test.ts:53` | — |
| Hopper hidden; first item visible during an append | DONE+TESTED (unit) and DEVICE-ONLY | Hopper only at `workspace.input` (`shelf_displays.ts:75,91-98`). Append copies, stages and swaps (`:214-249`). Test `listing_shelves_test.ts:84` | Two-player visual check. |
| Inventory feedback after the menu closes (shared helper) | DONE+TESTED | `runtime/menu_inventory.ts`, boundary check `tests/gameplay/menu_inventory_boundary.mjs` | Phone redraw is device-only. |

### C1 menus, C7, C9.1–4 and C9.11 (checked briefly)
| Item | Status | Evidence | Gap |
|---|---|---|---|
| Player paths on the shared helper | DONE+TESTED | Coverage test 3/3. The 60 direct constructors are all on the reviewed operator exception list or in the standalone Milestones pack. | The package-level comparison is not done. The packaged bundle is excluded by the scanner (`economy_bp/scripts/main.js` is in SKIP) and the bundle is stale (see the qualification errors). |
| Teller shows everything without a "More services" menu; auction off the teller | DONE | `teller_ui.ts:98-112` | "Server Card Services" is still a submenu, but the spec lists "Card services" as allowed. |
| Label limit | PARTIAL / DEVICE | `LABEL_MAX=28` (`ui/menu.ts:19`). Long text is moved into the body and truncated (`menu_test.ts:49`). | It is still provisional until measured on a phone. No source-wide test fails over-long labels; the helper truncates instead. |
| C7 admin start and peek | DONE+TESTED (spot) | `admin_ui.ts:136,193`, `crown_peek.ts`. Test `crown_auction_ui_test.ts:55` | Not reconciled in depth. |

## 1. Gaps that need code changes
- **G2 (S):** refresh `claim.owner` (label only) for ID-owned solo bases when the owner is online under a new name. File: `lc/team-bases.js` plus a test. Patch P1 is drafted and verified.
- **G1 (S, needs a user decision):** require `legacy|<name>|<id>` before granting name-only ownership of an unmigrated house. File: `lc/team-bases.js` (`soloOwner`, `mayUseBase`). This changes the documented "access until adoption" rule and test `team_bases.test.js:30`. It also locks out a real owner whose account name is ambiguous until an operator transfers the house. Not drafted.
- **G3 (S):** make the claim-tool pre-check and `confirmBaseSelection` use the same overlap rule, and add player-overlap tests. File: `lc/protection-manager.js`.
- **Packaging (S, outside this scope):** rebuild or requalify `economy_bp/scripts/main.js` so that `qualification_test.py` passes.
- **Test-only additions (S each):** frozen-screen Top Merchant/Top Hunter rows, grace reminder, member refused at base creation, a card Land claims tap, and profile long-name and empty-stats cases.

## 2. Device-only verification (CLIENT_CHECKLIST lines)
- Line 221: card and teller Teams, Land claims (non-operator `runCommand` scriptevent), Bounties, Ready to collect.
- Lines 222–223 and "Post-change" rows 1–2: stall picker, bundle Back, shelf append visibility, no visible hopper.
- Line 224: private and published bases, preview at walking height and invisible to a second player, grace, reclaim and notices.
- Line 225: counter HUD from both sides, hunter logout, exempt base logout.
- Line 227: attendant tap, `!help`, weekly winners, ties and profile privacy.
- Line 230: renamed owner keeps protection. A name-squatter **will currently pass** an unmigrated house (G1).
- Map-wall line 237: label replaced after a rename (fails for an offline owner until P1).
- Post-change row 4: inventory redraw within about one second. Button width measurement for C9.11.

## 3. Stale docs
- `AFTER_DEVICE_TESTING_TODO.md` §1, §3, §4, §5 and §7: boxes for C2, C3, C6 rules, C9.5–9.9 and "Land Claim lighter preview and directory" are unchecked, but the source and tests implement them. The December 1 checkpoint table is broadly accurate.
- `PLAN.md` C5 and C6 still say "implementation not started".
- `CLIENT_CHECKLIST.md` "Teams and team bases" preface and rows say Teams opens only from chat with "buttons later", "invited player gets no message (known)", "!teams fails (known)", "glued text known" and "owner is told to hand over leadership first". The source now has buttons, notices, busy retry, the text test and a direct Transfer leadership or Disband action. The "Remove a member… solo base" row predates the grace rules.
- `MENU_COVERAGE.md` and `menu_coverage.json` say 58 direct and 53 input forms. The clone has 60 and 54. The difference is only `economy/src/gameplay/map_setup_ui.ts` (operator, 4→6 direct and 2→3 input).
- `TEAMS_CLAIMS_REWARDS.md` line 28 (no unpublish in the team editor) reads as open, but it is fixed in `lc/ui-main.js:96-110`.
- PLAN C6.16 lists the share sources without mentioning that `templatePurchase` is excluded (see the awards table).

## 4. Drafted patch
- `out/solo_base_rename_label.patch` (P1): in `reconcileTeamLand`, an online owner's current gamertag replaces `claim.owner` for ID-owned solo bases (not team or Server bases). The change is saved through the existing verified `saveAllData(true)` and rolled back if the save fails. Access logic is unchanged because it already uses `basePlayerId`. The patch adds test "an online renamed owner refreshes only the label…".
  - The new test fails against the unpatched script (run in `out/work/unpatched`).
  - The full compat suite on the patched copy passes 325/325.
  - Apply with `patch -p1` from `server-framework/1.26.60.6/source`.
- `out/probes/tests/legacy_name_squat_probe.test.mjs`: documents G1 and G2 against the clone's unpatched source. It is not a proposed test.
