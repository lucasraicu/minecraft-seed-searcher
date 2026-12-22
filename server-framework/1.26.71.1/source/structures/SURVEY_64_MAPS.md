# 64-Grid Realm Survey: Coordinates & Automation Guide

## Approved display mode — fixed Server Day 0
Confirmed baseline (2026-10-27): survey the **final launch world after the operator finishes the arena, bank, plaza and other structures, before players begin**. Do not use the current test world or freeze the display before that setup is finished. This does not authorize moving structures, resetting world time or editing the existing test world.


Survey the initial world, then lock all64display maps before mounting. Later exploration/building must not refresh its terrain image. No unlocked linked explorer-copy workflow. Verify native locking, unchanged pixels after a controlled terrain change, persistence/restart and frame protection. Player-marker behavior needs separate native/client proof. Alignment/coverage gates below remain pending.

## Qualification Status & Design Constraints

- **Grid Qualification Status**: `PENDING_STAGE_0_QUALIFICATION`
- **Design Target**: Fixed 2048x2048 world border with an 8x8 grid of Level 1 (Zoom 1/4, 256x256 blocks) maps.
- **World Center Reference**: (X: `0`, Z: `0`).
- **Native Alignment Reality**: Bedrock maps snap to internal multiples of the map grid. Stage 0 native qualification must measure actual origin offsets and grid alignment on the target Bedrock runtime before freezing coordinates. World border coordinates must not be silently shifted or redesigned to 81 maps (9x9).
- **Qualification Manifest Input Contract**: Live execution (`--execute`) requires a verified versioned Stage 0 qualification manifest that strictly binds route hash, all 64 validated centers, 2048 border size, 256 grid scale, container ID, and world ID. The manifest is an operator input contract, NOT native runtime proof; runtime BDS grid qualification remains pending.
- **Operator Confirmation Gate**: Live execution strictly enforces `--step-confirm` with positive operator confirmation (`ok` ACK required; empty Enter, EOF, or uncertain inputs pause and are rejected). Subprocess STDIN delivery (exit 0) indicates pipe transport delivery only, NOT teleportation or map completion.
- **Touchless Survey Protocol**: No inventory manipulation (`/give`), no player buff effects (`/effect give`), and no held gestures. Operator inventory and status remain completely untouched.
- **Dry-Run Isolation**: Dry-run mode NEVER reads, writes, resets, or advances live progress files. Live progress is immutable during dry runs.
- **Truthful Metrics & Chunk Limitations**: Teleporting through candidate waypoints triggers chunk loading only within the operator's active simulation distance. It does NOT verify map item completion (maps verified = 0 until certified) or guarantee generation of all 16,384 chunks across the 2048x2048 realm.
- **Automation Tool**: Operator CLI is available at `scripts/auto_surveyor.py`. It operates in dry-run mode by default, requires explicit container/player targets, rejects selector injections, touches no player inventory, and fails closed until native grid qualification is verified.

## Candidate Midpoint Coordinates (8x8 Grid)

Each map in the 8x8 grid represents a Level 1 Map (Zoom 1/4, 256x256 blocks).
The 64 coordinates below represent nominal candidate centers relative to the reference center.

| Tile (Row, Col) | World X | World Z | Direct Teleport Command |
| :---: | :---: | :---: | :--- |
| **Row 1, Col 1** | `-896` | `-896` | `/tp @s -896 160 -896` |
| **Row 1, Col 2** | `-640` | `-896` | `/tp @s -640 160 -896` |
| **Row 1, Col 3** | `-384` | `-896` | `/tp @s -384 160 -896` |
| **Row 1, Col 4** | `-128` | `-896` | `/tp @s -128 160 -896` |
| **Row 1, Col 5** | `128` | `-896` | `/tp @s 128 160 -896` |
| **Row 1, Col 6** | `384` | `-896` | `/tp @s 384 160 -896` |
| **Row 1, Col 7** | `640` | `-896` | `/tp @s 640 160 -896` |
| **Row 1, Col 8** | `896` | `-896` | `/tp @s 896 160 -896` |
| **Row 2, Col 1** | `-896` | `-640` | `/tp @s -896 160 -640` |
| **Row 2, Col 2** | `-640` | `-640` | `/tp @s -640 160 -640` |
| **Row 2, Col 3** | `-384` | `-640` | `/tp @s -384 160 -640` |
| **Row 2, Col 4** | `-128` | `-640` | `/tp @s -128 160 -640` |
| **Row 2, Col 5** | `128` | `-640` | `/tp @s 128 160 -640` |
| **Row 2, Col 6** | `384` | `-640` | `/tp @s 384 160 -640` |
| **Row 2, Col 7** | `640` | `-640` | `/tp @s 640 160 -640` |
| **Row 2, Col 8** | `896` | `-640` | `/tp @s 896 160 -640` |
| **Row 3, Col 1** | `-896` | `-384` | `/tp @s -896 160 -384` |
| **Row 3, Col 2** | `-640` | `-384` | `/tp @s -640 160 -384` |
| **Row 3, Col 3** | `-384` | `-384` | `/tp @s -384 160 -384` |
| **Row 3, Col 4** | `-128` | `-384` | `/tp @s -128 160 -384` |
| **Row 3, Col 5** | `128` | `-384` | `/tp @s 128 160 -384` |
| **Row 3, Col 6** | `384` | `-384` | `/tp @s 384 160 -384` |
| **Row 3, Col 7** | `640` | `-384` | `/tp @s 640 160 -384` |
| **Row 3, Col 8** | `896` | `-384` | `/tp @s 896 160 -384` |
| **Row 4, Col 1** | `-896` | `-128` | `/tp @s -896 160 -128` |
| **Row 4, Col 2** | `-640` | `-128` | `/tp @s -640 160 -128` |
| **Row 4, Col 3** | `-384` | `-128` | `/tp @s -384 160 -128` |
| **Row 4, Col 4** | `-128` | `-128` | `/tp @s -128 160 -128` |
| **Row 4, Col 5** | `128` | `-128` | `/tp @s 128 160 -128` |
| **Row 4, Col 6** | `384` | `-128` | `/tp @s 384 160 -128` |
| **Row 4, Col 7** | `640` | `-128` | `/tp @s 640 160 -128` |
| **Row 4, Col 8** | `896` | `-128` | `/tp @s 896 160 -128` |
| **Row 5, Col 1** | `-896` | `128` | `/tp @s -896 160 128` |
| **Row 5, Col 2** | `-640` | `128` | `/tp @s -640 160 128` |
| **Row 5, Col 3** | `-384` | `128` | `/tp @s -384 160 128` |
| **Row 5, Col 4** | `-128` | `128` | `/tp @s -128 160 128` |
| **Row 5, Col 5** | `128` | `128` | `/tp @s 128 160 128` |
| **Row 5, Col 6** | `384` | `128` | `/tp @s 384 160 128` |
| **Row 5, Col 7** | `640` | `128` | `/tp @s 640 160 128` |
| **Row 5, Col 8** | `896` | `128` | `/tp @s 896 160 128` |
| **Row 6, Col 1** | `-896` | `384` | `/tp @s -896 160 384` |
| **Row 6, Col 2** | `-640` | `384` | `/tp @s -640 160 384` |
| **Row 6, Col 3** | `-384` | `384` | `/tp @s -384 160 384` |
| **Row 6, Col 4** | `-128` | `384` | `/tp @s -128 160 384` |
| **Row 6, Col 5** | `128` | `384` | `/tp @s 128 160 384` |
| **Row 6, Col 6** | `384` | `384` | `/tp @s 384 160 384` |
| **Row 6, Col 7** | `640` | `384` | `/tp @s 640 160 384` |
| **Row 6, Col 8** | `896` | `384` | `/tp @s 896 160 384` |
| **Row 7, Col 1** | `-896` | `640` | `/tp @s -896 160 640` |
| **Row 7, Col 2** | `-640` | `640` | `/tp @s -640 160 640` |
| **Row 7, Col 3** | `-384` | `640` | `/tp @s -384 160 640` |
| **Row 7, Col 4** | `-128` | `640` | `/tp @s -128 160 640` |
| **Row 7, Col 5** | `128` | `640` | `/tp @s 128 160 640` |
| **Row 7, Col 6** | `384` | `640` | `/tp @s 384 160 640` |
| **Row 7, Col 7** | `640` | `640` | `/tp @s 640 160 640` |
| **Row 7, Col 8** | `896` | `640` | `/tp @s 896 160 640` |
| **Row 8, Col 1** | `-896` | `896` | `/tp @s -896 160 896` |
| **Row 8, Col 2** | `-640` | `896` | `/tp @s -640 160 896` |
| **Row 8, Col 3** | `-384` | `896` | `/tp @s -384 160 896` |
| **Row 8, Col 4** | `-128` | `896` | `/tp @s -128 160 896` |
| **Row 8, Col 5** | `128` | `896` | `/tp @s 128 160 896` |
| **Row 8, Col 6** | `384` | `896` | `/tp @s 384 160 896` |
| **Row 8, Col 7** | `640` | `896` | `/tp @s 640 160 896` |
| **Row 8, Col 8** | `896` | `896` | `/tp @s 896 160 896` |
