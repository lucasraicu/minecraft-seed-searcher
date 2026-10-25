# Upcoming Minecraft versions — assessment (2026-10-24)

Current approved baseline remains Bedrock26.52/BDS1.26.52.3 and seed model MC_26_50.
This assessment is not evidence of successful26.60/26.70 compatibility and does not authorize a live upgrade.

Seed predictions remain version specific. New terrain/biome generation needs independent reference checks; a new cave biome alone does not prove every surface or structure prediction changes.
Official26.70.21 preview includes ice-cave generation changes and is explicitly work in progress.
https://feedback.minecraft.net/hc/en-us/articles/49758922088845-Minecraft-Beta-Preview-26-70-21

Land Claim4.0.0 supplied manifest requires server2.10.0-beta and server-ui2.2.0-beta. Beta APIs have no backward compatibility promise; stable minor/patch increments have stronger compatibility guarantees. Manifest-only edits are insufficient if used members change.
https://learn.microsoft.com/en-us/minecraft/creator/documents/scripting/versioning?view=minecraft-bedrock-stable

Geyser maintainers report26.60 ends RakNet client connections. Native BDS networking, firewall/tunnel support, voice integration and actual remote joins need separate verification. Geyser-specific port/config examples must not be copied into BDS uncritically.
https://geysermc.org/blog/preparing-for-nethernet/
BDS Docker maintainer documentation also describes NetherNet requirements:
https://github.com/itzg/docker-minecraft-bedrock-server/blob/master/README.md

Recommended migration: retain versioned backup and pack inventory; test released BDS in a disposable world copy with exact stack; verify startup, remote connections, protection, milestones, balances, item conservation, offline sales and recovery. Compare seed reference samples for supported features. Restore pre-upgrade backup for rollback; do not downgrade an upgraded world.
No exact December release date independently confirmed in this assessment. Future preview behavior can change.
