# Server framework — Bedrock 1.26.60.6

For the December 7 Build 58 checkpoint, use the [Build 58 reproduction guide](../../docs/central-town-device-findings/BUILD58-REPRODUCTION.md).

New computer: follow the [Docker test-world installation and transfer procedure](../../docs/DOCKER_TEST_WORLD.md).
Recorded running-state statements below describe historical verification; check
Docker and the current host before assuming the test server is running now.

**Active world: Framework 1.3.1 Empty Test 20261029**, freshly generated flat Creative world, no preplaced structures or old state. User specifically requested empty. Existing1.3.1packs and connection unchanged. See [fresh world verification](source/reviews/empty-framework-world-2026-10-29/VERIFICATION.json) and [setup notes](source/reviews/empty-framework-world-2026-10-29/README.md). Earlier world receipts below are historical.

Current installed update: **economy1.3.1 setup usability and gazebo**, user-approved installation/restart verified2026-10-29. All19installedpacks/bothworldpacklists/4778pairedbackupfiles verified; startuphealthy/invarianttrue/zero discrepancy/noerrors. See [installation receipt](source/reviews/competitive-survival-2026-10-28/SETUP_USABILITY_INSTALLATION.json), [independent verification](source/reviews/competitive-survival-2026-10-28/SETUP_USABILITY_POST_INSTALLATION.json), and [operator guide](source/reviews/competitive-survival-2026-10-28/SETUP_USABILITY_OPERATOR_GUIDE.md). Actualphone/iPadacceptancepending. Thetownisstillbeingbuilt;final64mapsandDay0remainpending. Older1.1–1.3.0receipts below are historical.

**Status: migration complete. Automated checks passed; Creative server running; iPad join and admin menu confirmed by the user.**

| Folder | Contents |
|---|---|
| `source/` | Version-specific framework source, tests, structures, plans and required historical provenance |
| `runtime/` | Exact engine download/image lock, SDK-aware native harness and reproducible staging tools |
| `packages/` | Economy1.1.0archives, compatibility overlays and exact selected19-packinventory |
| `verification/` | Build/source hashes, feature matrix,11freshnativePASSreceipts, budgets and offline logs |
| `deployment/` | Promotion/rollback evidence and actual26.60.6server startup |

The active server is **minecraft-framework-1.26.60.6-test-20261028**, external root `/Users/lucasraicu/Downloads/minecraft-framework-1.26.60.6-test-20261028`. Connect at **ioans-imac-pro.tailf1f04e.ts.net**, port **443**, Tailscale enabled. The endpoint now reports **1.26.60**, Creative. Noon and clear weather remain fixed. The server world is a copy; the previous1.26.52.3world and engine remain preserved and stopped.

The Crown Ender Cache now awards **32EnderPearls as two16-stacks**. All24rewarddeliveries, physical stopped-world custody and duplicate/partial/failure recovery were tested freshly on1.26.60.6and bound to current source/image evidence. No old nativePASSwas relabeled. The original frozen version remains under `../1.26.52.3` with its original source/deployed discrepancy recorded.

Use `/economy:admin → Structure Placement` for Arena, Lottery Gazebo, Nether Portal Hub, World Map Monument and Bounty Board. Arena input means intended entrance/standingY(flatworld4), derivingoriginY1. Moving an existing arena uses its separate backed-up workflow. Existing setup/commissioning rules and prior qualification gates remain. No buildings were automatically placed during migration.

The currentcompetitive/team/listing-backed-shelfsourceandnativequalification supersede the migration-onlyscope below. Authenticatedclient/setup/finalmapacceptance remains separate. See [verification/FEATURE_MATRIX.md](verification/FEATURE_MATRIX.md) for exact scope and remaining client/release gaps.

Rebuild from `source/server-addons/economy` using the lockfile and `npm ci`, then the existing core/gameplay/bank/runtime checks and `npm run build`, `npm run validate:pack`, `npm run package`, `npm run verify:dist`. The auction gate intentionally fails if its source/evidence changes. Vendor overlays use `source/server-addons/compatibility/build.py` and the archived original addon packages; build receipts contain exact inputs/artifacts.

World data/private runtime configuration are external, not part of the source snapshot. `deployment/PREVIOUS_WORLD_BACKUP.json` records the independently hash-verified pre-upgrade world/pack/config snapshot. Rollback means clean-stopping the new container and starting the preserved old one; never open a26.60-writtenDBin26.52. Current selected pack hashes and zero-error startup were independently verified. No commit or push was performed.
