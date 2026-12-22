# Central Bank Economy - Installation Guide

## Target Environment
- Engine: Bedrock Dedicated Server (BDS) 1.26.52.3 / Bedrock 26.52.
- Test server currently authorizes `allow-cheats=true`; preserve the deployment target's explicit setting. Economy permissions still require real operator authorization.
- World Setting: `Beta APIs` experiment enabled.
- Script API Permissions: Uses `@minecraft/server` (2.11.0-beta) and `@minecraft/server-ui` (2.3.0-beta) only. Does NOT request or require `@minecraft/server-net`, `server-admin`, or `server-gametest`.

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
   - Conduct a ground survey across the 33x37 bank footprint to determine `groundY`.
   - No underground vault is required. The source-bound layout assigns 60 native double chest pairs across two upstairs floors.
2. **In-Game Registration**:
   - Operator connects and opens `/economy:admin` or `!admin`, then fully closes chat.
   - Execute **Placement Preview** to confirm bounds `(CX-16, groundY, CZ-18)` to `(CX+16, groundY+31, CZ+18)`.
   - Confirm placement. The bank loads in uncommissioned maintenance mode (no trading/minting).
3. **Protection & Commissioning**:
   - Establish LandClaim 4.0 or server administrative claim covering building and perimeter.
   - Verify public UI interaction exceptions for teller, signs, terminal, and shop chests.
   - In the admin menu verify layout/storage checks and execute **Commission Bank**. Keep maintenance until authoritative claim/grave acknowledgments and all 60 native pairs pass; a confirmation checkbox alone is not proof.

## Required compatibility step
The supplied Land Claim 4.0.0 archive requests unavailable beta versions. Original archives fail startup on this BDS. A disposable copy passed startup after changing only its manifest dependencies from server `2.10.0-beta` to `2.11.0-beta`, and server-ui `2.2.0-beta` to `2.3.0-beta`. See `compatibility-lock.json`. This delivery does not include or modify that third-party pack. Use a publisher-supported compatible release or separately review this local manifest change before deployment. Startup success does not certify claims or public UI exceptions.

Before commissioning, test as both operator and ordinary member in a disposable world. Verify claim boundaries, public shop/teller interaction, denied physical container access, explosions, pistons, hoppers and fire. Keep maintenance enabled until all checks pass. Back up the stopped complete world together with exact pack versions before installation or update.

See [BANK_TEMPLATE_AND_TRANSFER.md](BANK_TEMPLATE_AND_TRANSFER.md) for the fresh empty template, cosmetic sanitization, new-seed setup, Ubuntu transfer and occupied-world migration limitations. Current redesign remains a candidate pending full-stack qualification.
