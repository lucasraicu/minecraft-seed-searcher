# Silent Movement — separate TEST prototype

Artifact: generated/Silent_Movement_TEST_ONLY.mcpack. No installation or world change has been performed. This is NOT part of the economy release. It contains only a vanilla-derived player definition and a separate manifest; no automatic license controller or gameplay scripts are included. The prototype begins OFF.

Use only a disposable world/copy with the operator's explicit setup approval. The source is Mojangv1.26.50.4, not an assertion of exact1.26.52.3matching. Six Python generation/archive tests and four JavaScript eligibility tests pass; Native walking-vibration on/off/control/restoration now passes; audio, nonmovement compatibility and automatic activation remain unverified.

## Operator test procedure (commands are examples, not yet executed)

1. Import the separate test pack into a disposable world. Record exact Bedrock version, manifest/archive hash and both client identities. Keep the economy release pack unchanged. Do not import another player.json override alongside it.
2. First verify normal movement, jumping, hunger, inventory, armor, effects, totems, death and respawn with the prototype OFF. Use two real clients: one moving hunter and one stationary listener. Record baseline footsteps on stone/wood/grass, swimming and nearby sculk movement response.
3. Target only the selected test hunter with the namespaced event:

   `/event entity "TestHunter" qualification:silent_movement_on`

   Replace the example name with the exact test account, never @a. Compare the SAME movements/surfaces/listener positions and sculk fixture. Other players should remain unchanged. Nonmovement sounds/actions must stay normal. A large sound-distance offset may only reduce frequency; any audible footsteps are a failed silence result, not a pass.
4. Disable the experiment and explicitly restore normal movement components:

   `/event entity "TestHunter" qualification:silent_movement_off`

   Repeat baseline checks and confirm movement sounds/sculk response return. Check disconnect/rejoin and restart; never assume a previous ON group is automatically cleared.
5. The separate eligibility.mjs controller has source tests for100block, license, online target, dimension, arena, multiple targets and session replacement. It is NOT wired into this pack. Manual event tests do not certify automatic proximity/licensing or release readiness.

Do not use global sound muting, forced sneaking/invisibility, teleport movement, or broad vibration damping as a substitute for the approved feature. Do not label this feature implemented from component presence alone. Successful native/player audio/automatic-controller results and a reviewed production integration plan are required before shipping an override.

## Native result, 2026-10-27

The initial run proved suppression but failed restoration: sensor power was 6/0/6/0 for baseline/on/other player/off. Removing the component alone did not reinstate default tracking. The corrected OFF event removes the silent group and applies an owned normal group (move/swim enabled, flap disabled, sound distance offset 1); ON removes that normal group first. All original Mojang fields remain unchanged. Retest passed 6/0/6/6 with each actor actually walking over 5 blocks. Evidence: `NATIVE_SILENT_MOVEMENT_RESTORE_PASS_20261027.json` in the colosseum-fix review directory.

One diagnostic retry used the documentation spelling `minecraft:movement.sound_distance_offset`; pinned BDS rejected that schema and did not load the definition. The working prototype retains `minecraft:movement_sound_distance_offset`, accepted by the pinned server. Both failures are preserved. Sound cadence/silence still needs the two-client listening procedure above. This prototype is not installed in any live world and is not shipped with the economy pack.
