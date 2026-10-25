# Central Bank Economy - Installation Guide

## Target Environment
- Engine: Bedrock Dedicated Server (BDS) 1.26.52.3 / 1.26.52.
- Server Setting: `cheats=false`.
- World Setting: `Beta APIs` experiment enabled.
- Script API Permissions: Uses `@minecraft/server` (2.10.0) and `@minecraft/server-ui` (2.2.0) only. Does NOT request or require `@minecraft/server-net`, `server-admin`, or `server-gametest`.

## Pack Deployment
1. Copy `economy_bp` to `<server>/behavior_packs/` and `economy_rp` to `<server>/resource_packs/` (or unpack `Central_Bank_Economy_BDS.zip`).
2. **Merge World Manifests** (merge examples; do NOT overwrite existing packs):
   - In `<world>/world_behavior_packs.json` add:
     `{"pack_id": "8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d", "version": [1, 0, 0]}`
   - In `<world>/world_resource_packs.json` add:
     `{"pack_id": "1c6e5d47-8a9b-4f0e-2d34-5a6b7c8d9e0a", "version": [1, 0, 0]}`
3. **Redistribution Policy**: Distribute only candidate packs. The 9 original user reference archives remain locked under `config/compatibility-lock.json` and must not be redistributed.

## Bank Placement & Commissioning Flow
1. **Location & Coordinates**:
   - Dimension: `minecraft:overworld` within the 2048x2048 boundary.
   - Determine centroid BLOCK coordinates `CX` and `CZ` directly (do NOT multiply chunk coordinates `*16`).
   - Conduct a ground survey across the 33x32 bank footprint to determine `groundY`.
   - Excavate or verify vault space beneath the footprint for the 80 escrow barrels.
2. **In-Game Registration**:
   - Operator connects and runs `/admin` (or `/economy:bank`).
   - Execute **Placement Preview** to confirm bounds `(CX-16, groundY, CZ-18)` to `(CX+16, groundY+31, CZ+18)`.
   - Confirm placement. The bank loads in uncommissioned maintenance mode (no trading/minting).
3. **Protection & Commissioning**:
   - Establish LandClaim 4.0 or server administrative claim covering building and perimeter.
   - Verify public UI interaction exceptions for teller, signs, terminal, and shop chests.
   - In `/admin`, verify layout and storage checks, check the external claim confirmation box, and execute **Commission Bank**.
