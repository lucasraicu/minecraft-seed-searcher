# Civic framework test world — October 28, 2026

Current admin setup is now [packs1.0.7 with center/base structure placement](../civic-admin-placement-2026-10-28/README.md). Receipts and behavior described below belong to this earlier deployment.

Current follow-up: [civic presentation corrections and packs1.0.6](../civic-presentation-fix-2026-10-28/README.md). The verification receipts below describe the preceding1.0.4 deployment.

The new **Civic Framework Flat Test** world is running in container `minecraft-civic-flat-test-20261028`, at `/Users/lucasraicu/Downloads/minecraft-civic-flat-test-20261028`.

Connect with Tailscale enabled: **ioans-imac-pro.tailf1f04e.ts.net**, port **443**. The old `minecraft-framework-flat-test-20261027` container is clean-stopped and preserved.

## Delivered in the candidate

- Remodeled bank with the approved benches/obsolete fixtures removed, five separate teller stations, Market/Wealth/Special Requests wallboards, and no floating leaderboard.
- Bank forms accept the structure origin and derive the internal center. Negative coordinates remain supported.
- Operators can inspect/interact with bank blocks and storage. Bank breaking, placement, and destructive-item restrictions remain enforced, including maintenance mode. Dedicated setup/admin commands remain available.
- Bank front-door welcome/directions and departure dialogs with cooldowns. Bank Land Claim messages, decorative smoke, and claim chimes are suppressed. Entry and exit use consistent bell sounds.
- Town setup from two manually marked corners, independent of the ordinary 75×75 player-claim limit. Registered structures retain their own feedback inside the town.
- Exact saved civic fixture routing; a copied block elsewhere is not authorized. Town protection activates only after a matching trusted Land Claim acknowledgement.
- Hostile spawn cleanup and boundary patrol, plus damage protection. Villagers, animals, pets, and golems are allowed. This is after-spawn removal, not a guarantee that a hostile entity never exists for one tick. World-wide spawning/difficulty/mob-griefing rules are unchanged.
- Teller sales of one Netherite Upgrade Smithing Template for 100 coins, with persisted funding/delivery intent, native item readback, replay protection, and held ambiguous outcomes.
- Other-chat advancement toast implementation preserved at 200 ticks (10 seconds), with the matching overlay included.
- Audit fixes: settled Special Request retirement, arena economics Back navigation, authoritative vendor claim tests, and explicit player availability messaging for gated combat functionality.

This is a blank flat world: no buildings, town boundary, bank registration, accounts, balances, or storage were migrated or seeded. Actual client acceptance and full production release qualification are not claimed.

## Start setup

Use `/economy:admin`.

1. For the bank, use **Placement Preview**, supply the desired structure origin X/Z, review, and confirm. This places and registers the current bank. Commissioning/storage/Treasury setup are separate operator steps.
2. For the town, choose **Town & Civic Structures**, stand at one corner and mark it, move to the opposite corner and mark it, then review/save. The full-height town boundary uses those X/Z corners. The user will encompass all civic structures manually; the system does not autosize it.
3. Place civic assets at separate locations, then register each using its actual minimum corner and clockwise rotation. Arena registration remains in **Arena Placement Setup**. Other assets use **Town & Civic Structures → Register placed civic structure**.

Registration does not place a structure. Check server diagnostics if a civic registration is rejected because of a player claim or persistence failure. Saving arena geometry still requires a server restart to load its combat configuration. Its native qualification gate stays closed.

## Structure commands

At 0° rotation:

```mcfunction
/structure load economy:arena_colosseum X Y Z
/structure load economy:lottery_final X Y Z
/structure load economy:nether_portal_hub X Y Z
/structure load economy:bounty_board_monument X Y Z
/structure load economy:world_map_monument X Y Z
```

All root, `economy:`, and `mystructure:` aliases for grounded exports have identical bytes.

| Asset | Export size | Vertical placement |
|---|---|---|
| Arena | 43×24×43 | Three empty bottom layers removed; origin is the actual base. On flat ground, Y=4 puts the base immediately above grass at Y=3. The fighting surface is raised within its foundation by design. |
| Lottery gazebo | 31×10×31 | Old grass/terrain underlay removed. Y=4 places the retained pavilion and vegetation on the existing flat terrain. |
| Nether hub | 27×37×25 | Seven layers below the first grass layer removed. Its grass layer is now local Y=0; use Y=3 on this flat world to align grass surfaces. |

After registration, tap the gazebo's central chiseled-quartz floor block (local `15,0,15`) for lottery access. The bounty monument's lectern is local `5,2,2`. The map monument's cartography table is local `5,2,3`. Economy services require bank commissioning. The 64 final Day0 maps are not populated automatically.

Minecraft `/structure delete` deletes a saved definition, not placed world blocks. The user specifically approved clearing the old gazebo box `-200 4 150` through `-170 14 180`, including overlapping bank blocks. That exact clear changed 1,945 blocks; its temporary ticking area was removed. See `APPROVED_GAZEBO_CLEAR.json` and the verified pre-clear backup receipt.

## Verification and limits

Core 626, gameplay 483, bank 145, runtime 257, compatibility 235, Python packaging 104, and Node packaging 21 tests passed. Build, pack validation, deterministic packaging, archive verification, catalog/grounding verification, installed-file hashes, flat terrain readback, runtime accounting, and HTTPS join checks passed. Compatibility includes the previously omitted vendor Land Claim suite.

`BUILD_RECEIPT.json` freezes 247 source/asset inputs and four economy archives. `NEW_WORLD_STAGING.json` inventories all 19 selected packs. `NEW_WORLD_DEPLOYMENT.json` records runtime/startup observations. Authoring structure sources were preserved.

The original two disposable native runs were followed by one explicitly approved retry:

1. Failed on unsupported dynamic properties on stackable items before charge/delivery. Replaced purchase identification with native-supported lore.
2. Passed actual template delivery/accounting/cold replay and town hostile/passive/damage protection. Stopped because the test setup omitted the packager-injected bank asset, and exposed a disconnected-player loop. The setup now uses actual package bytes and the loop skips invalid players.

3. **PASS** on the approved final retry: actual template delivery at 100 coins and cold replay, correlated town protection with hostile removal/passive preservation/native damage cancellation, remodeled bank boards and five distinct tellers across refresh/reload, and native placement of the grounded arena, gazebo, and Nether hub. No scripting errors were logged. See `NATIVE_RESULT_3.json` and `NATIVE_RUN_3.log`.

The scoped native batch passed. The final run charged 13.80 seconds; cumulative usage is 5,963.46 / 6,257.79 seconds. All three authorized runs are consumed; no further runs are authorized by that grant. Source/archive hashes and all 19 installed packs (1,694 files) were independently rechecked after the run. The disposable test did not modify the manual test world.

The manual test server startup recognizes the remodeled bank, grounded arena, gazebo, and 37-high Nether hub. Startup accounting is healthy with zero accounts/balances; commands and relay are ready. Terrain is grass Y=3, air Y=4. Initial unloaded-chunk diagnostic errors were resolved by temporary preload, which was removed.

Full multiplayer arena admission/deaths/graves/XP/home/reconnect, hit-triggered wilderness capabilities, Silent Stalker audio/automatic activation, actual client popup/audio timing, final locked Day0 maps, representative mixed-load performance, and booting a disposable combined backup restore remain explicit release acceptance gaps. Mocks and source changes do not certify those behaviors. See `AUDIT_RESOLUTIONS.md`.
