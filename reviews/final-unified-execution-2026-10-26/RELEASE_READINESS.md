# Release Readiness Report & Operational Guide

**Date:** 2026-10-26  
**Addon:** Bedrock Central Bank & Player Economy  
**Review Directory:** `reviews/final-unified-execution-2026-10-26/`  
**Deployment Policy:** **DO NOT DEPLOY LIVE WITHOUT SEPARATE EXPLICIT APPROVAL**  

---

## 1. Verified Release Artifacts

All distribution archives have been packaged via `packager.py` and strictly verified using `verifier.mjs`.

| Artifact Name | Path | Size | SHA-256 Checksum |
|---|---|---|---|
| **Central Bank Economy Addon** | `server-addons/economy/dist/Central_Bank_Economy.mcaddon` | 242,220 bytes | `4e5686540735600cad8ba26802d7f2aaf48c76b85cabcbf63d820c423c169409` |
| **BDS Server Deploy Zip** | `server-addons/economy/dist/Central_Bank_Economy_BDS.zip` | 308,571 bytes | `37eeb32710d290f20f8c173abd88558e9127466eae39b5ad664de021a2b5f55e` |
| **Behavior Pack Mcpack** | `server-addons/economy/dist/economy_bp.mcpack` | 258,550 bytes | `b78166de019194f688f3226023a5e1b4d7e34ce33f357c0086e5481656fc952a` |
| **Resource Pack Mcpack** | `server-addons/economy/dist/economy_rp.mcpack` | 4,363 bytes | `d8fca0fc8208ed812a0cd2d9cfc3971d7503f73af5c8ec1e59a6c57369100b24` |
| **Compiled Main Script** | `server-addons/economy/economy_bp/scripts/main.js` | 1,027,864 bytes | `611296b7abb78717d3d476cff45854146f480af4ad3a71da01427486b0936863` |

---

## 2. Pack Linkage & Manifest Verification

### 2.1 Behavior Pack (`economy_bp/manifest.json`)
- **Header UUID:** `3f58a741-2c9b-449e-a89e-28b9fb6c0123` (Version: `[1, 0, 0]`)
- **Script Module:** `b592a348-1f6e-4b47-9dc5-d014bc089876` (`scripts/main.js`, Version: `[1, 0, 0]`)
- **Pinned Dependencies:**
  - `@minecraft/server`: `1.13.0`
  - `@minecraft/server-ui`: `1.3.0`
  - Resource Pack Linkage UUID: `8a12e345-6b7c-489d-9f01-e234bc567890`

### 2.2 Resource Pack (`economy_rp/manifest.json`)
- **Header UUID:** `8a12e345-6b7c-489d-9f01-e234bc567890` (Version: `[1, 0, 0]`)
- **Resource Module:** `9c23f456-7a8b-490e-af12-f345cd678901` (Version: `[1, 0, 0]`)

### 2.3 Registered Custom Blocks & Items
- **Custom Blocks:**
  - `economy:market_stall`
  - `economy:market_board`
  - `economy:wealth_board`
  - `economy:job_board`
  - `economy:lottery_terminal`
- **Custom Items:**
  - `economy:bank_card` (Texture: `textures/items/bank_card.png`, max stack 1)
  - `economy:bounty_compass` (Texture: `textures/items/bounty_compass.png`, max stack 1)

---

## 3. Operator Procedures

### 3.1 Pre-Deployment Verification Checklist
1. Verify server is completely stopped: `systemctl stop bedrock-server` (or process termination).
2. Create full world backup archive before file modifications: `tar -czf backup_world_$(date +%s).tar.gz worlds/world`.
3. Verify file hashes match section 1 above before copying.
4. Ensure target server BDS version is >= 1.21.50.

### 3.2 Bank Commissioning Sequence
1. Place bank structure in the world via structure block or monument builder (`bank.mcstructure`).
2. An authorized operator connects to the server (`playerPermissionLevel === PlayerPermissionLevel.Operator`).
3. Run the bank survey / commissioning command: `!commission`.
4. Automated preflight checks:
   - Verifies 60 double chest storage pairs upstairs in 20 columns.
   - Verifies 20 market stalls downstairs with shulker boxes / barrels.
   - Verifies 5 bank tellers with `economy:bank` tag.
   - Verifies 3 wallboards (`market_board`, `wealth_board`, `job_board`).
5. After validation succeeds, bank status transitions from `UNCOMMISSIONED` to `COMMISSIONED`. Maintenance mode is toggled OFF.

### 3.3 Ongoing Treasury Management
- Operators replenish the free reserve by typing `!treasury` and depositing whole diamonds.
- 1 diamond = 10 coins of backing added to `royal:free`. Zero personal coins credited to operator.

---

## 4. Known Boundaries & Limitations

1. **Live Deployment Approval Gate:**
   - As mandated by the user rules and plan instructions, **no live deployment or world mutation is permitted without separate explicit operator authorization**.
2. **Bedrock Dynamic Property Stackability:**
   - Stackable items cannot hold dynamic properties in BDS. Bounty compass tracking strictly requires the non-stackable `economy:bounty_compass`.
3. **Chicago Civil Time Boundaries:**
   - Lottery draws (22:00) and Auction closures (21:30) are synchronized to America/Chicago civil time. Server system clock must maintain accurate NTP synchronization.

---

## 5. Rollback Plan

If unexpected server instability or corruption occurs during deployment:
1. **Stop Server:** Immediately stop BDS process.
2. **Restore World Data:** Extract pre-deployment backup: `tar -xzf backup_world_<timestamp>.tar.gz -C worlds/world`.
3. **Remove Addon Packs:**
   - Delete `behavior_packs/economy_bp`
   - Delete `resource_packs/economy_rp`
4. **Revert Configuration:** Revert `valid_known_packs.json` and `world_behavior_packs.json` / `world_resource_packs.json` to previous state.
5. **Start Server:** Restart BDS and verify vanilla gameplay resumes without data loss.

