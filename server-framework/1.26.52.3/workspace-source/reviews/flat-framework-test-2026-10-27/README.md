# Current-framework flat test world — running

User explicitly authorized deploying the current framework into a NEW flat world, then clarified the old test world/packages must stay untouched. This is a manual client test server, not production release approval or a new automated native-test campaign.

Connect with Tailscale enabled on phone/iPad:
- Address: ioans-imac-pro.tailf1f04e.ts.net
- Port:443
- World: Flat Framework Test
- Server container: minecraft-framework-flat-test-20261027
- Files: /Users/lucasraicu/Downloads/minecraft-framework-flat-test-20261027
- Both existing allowlisted accounts configured as operators.25slots. Survival, cheats enabled,25%sleep, normal daylight cycle. GrassY3; spawn0,4,0.

## Included current framework

9activeBPs/10activeRPs: economy1.0.2, BedrockAdvancements/mobile-book overlay, WorldBorder, Dynamic Lighting, Gravestones/direct inventory recovery/discard/reconnect support, Land Claim/bank protection, Twixxel's Stalkers, selected dedicated VCMC Server, Brewing Potion Guide and Clear Glass resources. Separate Silent Stalker TEST-only player-definition pack is present/defaultOFF in THIS new test world, never inserted into economy release archives. Its automatic license controller is not integrated yet. Sixteen milestone definitions come from the current economy integration; do not add the obsolete standalone Signature7 pack and create duplicates.

ALL_UPDATED_ADDONS_AUDIT.json verifies39owned compatibility files/manifest semantics and7dedicatedVCMCfiles against current source. Canonical economyBP/RP manifests/modules/cross-dependencies incremented1.0.2 for cache refresh; actual gameplay main unchangedSHAce2d374a13a079dfcc31f1e3ea2f0dc34f517205e4bcd8e8ea5f44cc24967046. Four rebuilt archives and175inputs independently verified.100packaging tests pass. Old world remains at its original location; watched oldworld/access/settings hashes unchanged. Existing stopped oldcontainer was neither replaced nor restarted.

## Begin setup

Open `/economy:admin`, close chat, then use placement/registration/commissioning tools. The bank correctly starts in maintenance with no account balances/reserve; services require valid operator setup. Place/register the20storagecolumns, arena geometry and service components as designed. No structures were automatically placed and no coins/diamonds were invented. Real1280diamond Treasury deposit remains an operator action through its backed admin deposit flow.

Structure assets available:
```text
/structure load economy:bank_empty X Y Z
/structure load economy:arena_colosseum X Y Z
/structure load economy:bounty_board_monument X Y Z
/structure load economy:lottery_final X Y Z
/structure load economy:world_map_monument X Y Z
```
ReplaceX Y Zwith intended origins. Loading an asset alone does not register functional services. Map command places empty frames, not surveyed/locked64maps. Final launch-worldDay0snapshot remains separate.

Silent Stalker manual audio test directly on this server:
```text
/event entity @s qualification:silent_movement_on
/event entity @s qualification:silent_movement_off
```
Two accounts: one walks/runs on stone/wood/grass; other listens from4blocks away. CompareOFF/ON/OFF and confirm ordinary sounds/other player remain normal. Native movement suppression/restoration passed; audio/private visibility and automatic activation are not certified by a server API call.

## Verification and backup

Final startup: all9BPstackentries, current1.0.2, healthy economy/invariant/zero discrepancy, commands and bank asset available, dedicatedVCMCrelay ready, no script/contentERROR. PrivateHTTPSjoinendpoint returns200 with validTLS. Actualphone/iPadjoin/gameplay not yet claimed. Terrain checked at0,3,0 /32,3,32 /-32,3,-32 plus air above spawn. Temporary preload tickingarea removed.

Clean-stopped final baseline: backup-ready-for-client-testing under newroot, with1706files covering world/all19activeBPs/RPs/config/access lists; independent restore copy hashes verified. Vanilla runtime reproducible from recorded image identity. This is consistent baseline backup and file-restore proof, not a certificate of every gameplay recovery path or a native run of the restored copy. No live launch-world approval inferred.

Stop/start only this new server with `docker stop minecraft-framework-flat-test-20261027` / `docker start minecraft-framework-flat-test-20261027`. Old and new servers share connection ports: to switch back, stop the flatserver before starting the old one. Do not overwrite either world's files.

## Current update — 2026-10-28

Economy packs now run 1.0.3 on the same flat world: signed bank coordinates with field errors and placement hints; automatic arena entrance floor checkpoint from minimum corner/rotation. Current source/archive/deployment evidence is in `../setup-coordinate-fix-2026-10-28/`; older 1.0.2 receipts are historical. Existing world retained. Use console `stop` (poc-console) with restart policy temporarily disabled for clean shutdown, then restore unless-stopped; Docker stop alone timed out during this update.
