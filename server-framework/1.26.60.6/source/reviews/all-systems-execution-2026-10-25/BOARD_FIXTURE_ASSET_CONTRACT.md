# Board Fixture & Lottery Terminal Asset Contract

> **Author**: Gemini High (Worker `gemini-3`, Role: `code`)  
> **Status**: Frozen Contract for Wave 2 Asset Ownership  
> **Verification**: Verified via `reviews/all-systems-execution-2026-10-25/worker_check.py` (`board-assets-smoke`, `board-assets`)

---

## 1. Executive Summary & Purpose

This specification establishes and freezes the authoritative Bedrock Behavior Pack (BP) and Resource Pack (RP) asset contract for the four custom interactive fixtures in the Central Bank & Economy addon:
1. `economy:market_board`: Market Listings Directory wallboard
2. `economy:wealth_board`: Wealth Leaderboard wallboard
3. `economy:job_board`: Job Bounty Board wallboard
4. `economy:lottery_terminal`: Gazebo Community Lottery Terminal

These assets are authored independently in accordance with the Wave 2 asset plan. They provide stable block identifiers, cardinal direction rotations, thin wall-mounted geometry, full-block terminal geometry, vanilla texture atlas references, sound bindings, and localized text.

All runtime interaction routing is decoupled and deferred to Wave 3 (Owner C) and Wave 4 (Owner D) via global Script API event listeners. No custom block components are registered in JSON, preventing startup registration race conditions.

---

## 2. Frozen Block Identifiers & Component Contracts

### 2.1 Wallboard Fixtures (Thin Geometry)

| Block Identifier | Menu Category | Geometry Identifier | Map Color | Material Texture Alias | Sound Set | Localization Name |
|---|---|---|---|---|---|---|
| `economy:market_board` | `construction` | `geometry.bank_board` | `#c4a482` | `economy_market_board` | `wood` | Market Listings Directory |
| `economy:wealth_board` | `construction` | `geometry.bank_board` | `#f5d033` | `economy_wealth_board` | `metal` | Wealth Leaderboard |
| `economy:job_board` | `construction` | `geometry.bank_board` | `#4a423b` | `economy_job_board` | `wood` | Job Bounty Board |

#### Thin Wall-Mounted Geometry & Permutations
- **Model File**: `server-addons/economy/economy_rp/models/blocks/bank_board.geo.json` (`geometry.bank_board`, format `1.12.0`).
- **Dimensions**: Width = 16, Height = 16, Thickness = 1 unit (`size: [16, 16, 1]`, `origin: [-8, 0, 7]`). Flush against the back plane.
- **Traits & States**: Declares `minecraft:placement_direction` trait with enabled state `minecraft:cardinal_direction` and `y_rotation_offset: 180.0`.
- **4 Cardinal Direction Permutations**:
  - `north`: `rotation: [0, 0, 0]` (Mounted on south-facing wall boundary, visible face facing North)
  - `south`: `rotation: [0, 180, 0]` (Mounted on north-facing wall boundary, visible face facing South)
  - `east`: `rotation: [0, 270, 0]` (Mounted on west-facing wall boundary, visible face facing East)
  - `west`: `rotation: [0, 90, 0]` (Mounted on east-facing wall boundary, visible face facing West)
- **Collision & Selection Parity**:
  - `minecraft:collision_box`: `origin: [-8, 0, 7]`, `size: [16, 16, 1]`.
  - `minecraft:selection_box`: `origin: [-8, 0, 7]`, `size: [16, 16, 1]`.
  - Consistent box bounds guarantee identical raycasting and hit-testing across touch, controller, and keyboard/mouse inputs.
- **Prohibited Native Components**:
  - `minecraft:inventory` and `minecraft:container` are strictly omitted to prevent invisible container item duplication or loss.
  - `minecraft:loot` is omitted to prevent physical currency/ticket item drops upon destruction.

### 2.2 Lottery Terminal (Full Block)

| Block Identifier | Menu Category | Geometry Identifier | Map Color | Sound Set | Localization Name |
|---|---|---|---|---|---|
| `economy:lottery_terminal` | `construction` | `geometry.full_block` | `#2c1d27` | `stone` | Gazebo Lottery Terminal |

#### Material Instances & Atlas References
Reuses established `economy:market_stall` conventions and min engine pins (`1.21.0`):
- `*` (Sides): `economy_lottery_terminal_side` (`textures/blocks/gilded_blackstone`)
- `up` (Top Console): `economy_lottery_terminal_top` (`textures/blocks/lodestone_top`)
- `down` (Base): `economy_lottery_terminal_bottom` (`textures/blocks/crying_obsidian`)
- `north` (Front Screen): `economy_lottery_terminal_front` (`textures/blocks/respawn_anchor_top_off`)
- Prohibits native container inventories and physical ticket drops.

---

## 3. Texture Atlas & Non-Destructive Asset Preservation

### 3.1 Verified Vanilla Texture Atlas References
No new raster image files (`.png`) were created. All textures map to verified, stable vanilla Bedrock terrain textures in `economy_rp/textures/terrain_texture.json`:

```json
{
  "economy_market_board": { "textures": "textures/blocks/cartography_table_top" },
  "economy_wealth_board": { "textures": "textures/blocks/gold_block" },
  "economy_job_board": { "textures": "textures/blocks/smithing_table_top" },
  "economy_lottery_terminal_side": { "textures": "textures/blocks/gilded_blackstone" },
  "economy_lottery_terminal_top": { "textures": "textures/blocks/lodestone_top" },
  "economy_lottery_terminal_bottom": { "textures": "textures/blocks/crying_obsidian" },
  "economy_lottery_terminal_front": { "textures": "textures/blocks/respawn_anchor_top_off" }
}
```

### 3.2 Non-Destructive Preservation Proof
Existing entries in `terrain_texture.json`, `blocks.json`, and `en_US.lang` are strictly preserved:
- `terrain_texture.json`: `economy_stall_side`, `economy_stall_top`, and `economy_stall_bottom` preserved verbatim.
- `blocks.json`: `economy:market_stall` (`sound: "wood"`) preserved verbatim.
- `en_US.lang`: `pack.name`, `pack.description`, `item.economy:bank_card.name`, `entity.economy:teller.name`, `entity.economy:display.name`, `tile.economy:market_stall.name`, and `item.economy:bank_storage_double_chest.name` preserved verbatim.

---

## 4. Future Wiring Contract for Wave 3 (Owner C) & Wave 4 (Owner D)

### 4.1 Script API Global Interaction Routing
In Bedrock Scripting API (`@minecraft/server`), interaction routing is hooked via global event listeners rather than per-block custom components. This avoids engine-level registration crashes and keeps core block definitions lightweight.

Target handler mapping for Wave 4 (Owner D):
```typescript
world.beforeEvents.playerInteractWithBlock.subscribe((event) => {
  const blockId = event.block.typeId;
  switch (blockId) {
    case "economy:market_board":
      // Cancel vanilla placement/block action and open Market Directory Modal
      event.cancel = true;
      system.run(() => MarketUI.openDirectory(event.player));
      break;
    case "economy:wealth_board":
      // Cancel and open Wealth Leaderboard Modal
      event.cancel = true;
      system.run(() => LeaderboardUI.openLeaderboard(event.player));
      break;
    case "economy:job_board":
      // Cancel and open Job Bounty Board Modal
      event.cancel = true;
      system.run(() => JobBoardUI.openJobBoard(event.player));
      break;
    case "economy:lottery_terminal":
      // Cancel and open Gazebo Lottery Modal
      event.cancel = true;
      system.run(() => LotteryUI.openTerminal(event.player));
      break;
  }
});
```

### 4.2 Protection Whitelist Integration (Wave 3 / Owner C)
In `server-addons/compatibility/` and `src/runtime/bank_protection_bridge.ts`, administrative bank protection must whitelist interaction with these four block identifiers alongside the 5 tellers and 20 stalls, while maintaining block-break and explosion immunity.

---

## 5. Verification Suite & Test Summary

Automated qualification is implemented in `server-addons/economy/tests/packaging/board_assets_test.py`:
- `test_all_bp_block_files_exist_and_validate`: Schema compliance for all 4 BP definitions.
- `test_blocks_json_registrations`: RP block sound mappings.
- `test_terrain_texture_atlas_refs_and_no_new_raster`: Texture atlas bindings and raster invariance.
- `test_bank_board_geometry_and_thickness`: 1-unit thickness and 16x16 bounds in `bank_board.geo.json`.
- `test_four_cardinal_directions_permutations`: Rotation permutations covering `north`, `south`, `east`, `west`.
- `test_selection_and_collision_box_clickable_parity`: Selection/collision box parity and clickability for all input modes.
- `test_localization_entries_present_and_human_readable`: Localization in `en_US.lang`.
- `test_non_destructive_preservation_of_existing_assets`: Verbatim preservation of existing stall, card, and teller entries.
- `test_invalid_fixture_cases_rejected`: Meaningful negative testing confirming rejection of invalid identifiers, missing rotations, thick geometry, mismatched boxes, and prohibited inventory/loot components.

Execution results:
```
Ran 9 tests in 0.004s - OK
```

---

## 6. Native Limitations & Pending BDS Qualification

> [!WARNING] Native BDS Proof Required
> The Python and JSON schema tests executed here provide structural, syntax, and asset linkage verification within the repository. They do **not** constitute proof of native Bedrock Dedicated Server (BDS) runtime execution.

Pending qualification tasks for subsequent integration waves:
1. **Client Render & Shading**: Visual confirmation of custom `geometry.bank_board` lighting and surface normal rendering across target platforms (Windows PC, Android/iOS mobile, and Consoles).
2. **Raycast Hit-Testing**: Live confirmation of touch-screen tap, controller cursor, and keyboard raycasting against 1-unit thin wallboards.
3. **Structure Placement**: Native placement and pairing within the derived template `bank-empty.mcstructure` via the Wave 5 (Owner E) pipeline. No live world modifications or building mutations have been executed in this subtask.
