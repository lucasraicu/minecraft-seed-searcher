# Operator placement and Silent Stalker test

2026-10-27. Commands checked against actual development economy_bp.mcpack archive paths. No world has been changed. The connected test server must actually have this package installed; a successful local build does not establish deployment. Cheats and operator permission are required.

## Structure placement

Replace X Y Z with each intended structure origin, or use ~ ~ ~ at its intended origin. Structures occupy space from that origin and can overwrite existing blocks. Commands place assets; they do not automatically commission functional services.

```text
/structure load economy:bank_empty X Y Z
/structure load economy:arena_colosseum X Y Z
/structure load economy:bounty_board_monument X Y Z
/structure load economy:lottery_final X Y Z
/structure load economy:world_map_monument X Y Z
```

Optional plaza assets: economy:city_fountain, economy:lamp_post_medieval and economy:nether_portal_hub use the same command syntax. Bank placement can alternatively use /economy:admin placement preview, which records the placement. For a manually loaded bank, /economy:admin exposes Register Bank Placement; register its centroid/ground coordinates and complete the existing component/protection/commissioning checks. Arena origin/rotation and combat setup also need registration before games can run. Bank wall menus are registered components, not standalone structure copies.

The map-monument command places the frame structure, not an already surveyed 64-map image. You can place its empty frame structure in the test world whenever ready. Populate and lock the intended Day 0 snapshot after the final launch-world structures are arranged. No automatic terrain updates or linked explorer copies. Loading a populated map structure into a different world is not a substitute for surveying that world.

## Two-client Silent Stalker audio test

Separate artifact: SILENT_STALKER_RESEARCH/generated/Silent_Movement_TEST_ONLY.mcpack. Transfer it to the world-hosting phone/iPad (for example AirDrop from the Mac), open it with Minecraft and activate its behavior pack in a NEW disposable test world with cheats/multiplayer enabled. Do not add another player-definition override. The prototype is not installed on the existing test server or included in the economy package.

1. Join that same world from phone and iPad with two different accounts. Moving tester has operator permission; listener stands still about4blocks away. Turn game sound up on the listener; avoid ambient/noisy areas and sneaking.
2. Establish baseline: walk/run/jump on stone, wood and grass for20seconds per surface. Listener records whether footsteps can be heard. Check normal swimming separately.
3. Moving tester types `/event entity @s qualification:silent_movement_on`. Repeat the same route/distance/speeds. Listener checks for ANY footsteps, including after sustained running. Check movement sculk response separately.
4. Moving tester types `/event entity @s qualification:silent_movement_off`. Repeat; normal footsteps and sculk response must return.
5. Swap who walks. Verify the other account was never muted. With effect ON, confirm unrelated actions such as breaking/placing blocks and taking damage still sound normal. Check normal armor/effects/Totem/death behavior in this disposable world; no production inventory is involved.
6. Report both device versions and OFF/ON/OFF results by surface; report commands/errors verbatim. Native server evidence already proves walking-vibration6/0/6/6, not audio silence. Manual events do not prove automatic license/proximity activation.

Official command reference: https://learn.microsoft.com/en-us/minecraft/creator/commands/commands/structure and https://learn.microsoft.com/en-us/minecraft/creator/commands/commands/event .
