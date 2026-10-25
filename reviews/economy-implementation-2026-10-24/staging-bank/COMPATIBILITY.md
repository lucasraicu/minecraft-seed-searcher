# Bedrock Economy Addon — Phase 0 Asset & Environment Compatibility Report

**Revision:** 1.0 • **Date:** 2026-10-24 • **Worker:** `gemini-1` (Gemini High Reasoning)  
**Scope:** Phase 0 ASSET/ENVIRONMENT Proof Only  
**Repository Baseline Digest:** `2203318c28097d0c311712302393152614082df7da00cded212ad0d84036552c`  
**HEAD:** `a5374ea3d2a2b21729fc9adbd7309dad8c761ee1`

---

## 1. Executive Summary

This report establishes the baseline factual evidence for Phase 0 of the Bedrock Central Bank & Player Economy implementation. All inspections were executed read-only within an isolated workspace using the dedicated dependency-free tool `server-addons/economy/tools/inspect_environment.py`. No destructive writes, git mutations, package installations, or external service modifications were performed.

### Key Proof Outcomes:
1. **Bank Structure Dimensions:** Verified as **33 × 32 × 37** blocks ($X=33, Y=32, Z=37$), total volume **39,072 blocks**, `format_version: 2`.
2. **Placement Bounds Relative to Centroid $(C_X, C_Z)$:**
   - Minimum Corner: $(C_X - 16, \text{groundY}, C_Z - 18)$
   - Maximum Corner: $(C_X + 16, \text{groundY} + 31, C_Z + 18)$
3. **Structure File Integrity Finding:** The snapshot file `bank.mcstructure` contains a 32 KiB extraction stream buffer artifact (8 repeating 7-byte pointer splices) and a trailing truncation at offset 271,186. The inspection tool de-chunks this stream in-memory without modifying disk bytes, successfully recovering all 192 palette entries, 20 entities, and 220 tile entities.
4. **Interactive Block Layout:**
   - **Containers:** 69 colored `minecraft:*_shulker_box` containers (not wooden chests).
   - **Signs:** 70 `minecraft:wall_sign` blocks.
   - **Detected Stalls:** 69 stalls paired by container and overhead/adjacent sign coordinates.
   - **Other Interactive:** 28 droppers, 23 item frames, 17 flower pots, 9 cauldrons, 2 hoppers, 1 enchantment table.
   - **Entities:** 20 entities, all `minecraft:painting`.
5. **Addon Binaries Availability:** All **10 third-party addons** referenced in `SERVER_SETUP_GUIDE.md` are **MISSING from the snapshot**. Only documentation and guide references exist in the repository.
6. **Tooling & Runtime Availability:** Python 3.13.15 is fully functional. Node.js v20.20.2 is installed. However, `npm` execution is blocked by the worker sandbox outside the workspace, `tsc` is absent from PATH, and `bedrock_server` binaries are missing from the snapshot.

---

## 2. Bank Structure Analysis (`bank.mcstructure`)

### A. File Artifact Details
- **Path:** `server-addons/economy/economy_bp/structures/bank.mcstructure`  
  (Identical mirror present at `Bank/bank.mcstructure`)
- **File Size:** 271,242 bytes
- **SHA-256 Digest:** `6b88ac76da283002f465f0094832d6f50b1cb070996280ca75f2f153aad3b7f3`
- **Format Version:** 2
- **Dimensions:** $X=33, Y=32, Z=37$
- **Total Blocks:** 39,072 ($33 \times 32 \times 37$)
- **Captured World Origin:** $(X=223, Y=65, Z=269)$
- **Linear Index Formula:** $\text{index} = (\text{local}_X \times 32 + \text{local}_Y) \times 37 + \text{local}_Z$ (Standard Bedrock YZX coordinate ordering)

### B. Extraction Stream Corruption Evidence
The raw NBT binary contains an uncurated buffer-flush artifact originating from the extraction tool that dumped the structure from BDS:
- **Periodic Chunk Splicing:** Every 32,768 bytes (32 KiB), exactly 7 bytes of userspace memory address (`0x7ff9...`) + tag byte `0x03` were inserted into the stream.
- **Corrupt Slices (8 total):**
  1. `[9310:9317]`: `f0 c6 60 06 f9 7f 03`
  2. `[42078:42085]`: `2b cd ca d6 f9 7f 03`
  3. `[74846:74853]`: `a3 fa 26 59 f9 7f 03`
  4. `[107614:107621]`: `c8 4f 35 9b f9 7f 03`
  5. `[140382:140389]`: `a2 1e 8e b1 f9 7f 03`
  6. `[173150:173157]`: `20 25 f1 02 f9 7f 03`
  7. `[205918:205925]`: `f6 28 f8 29 f9 7f 03`
  8. `[238686:238693]`: `3d e9 81 0f f9 7f 03`
- **Trailing Truncation:** At offset 271,186, the file terminates abruptly during the `z` coordinate integer of the final Shulker Box, omitting the remaining coordinate byte and closing `TAG_End` bytes.
- **Remediation for Phase 1/2:** The inspection tool's `dechunk_bank_stream()` reconstructs the clean 271,186-byte stream in memory. For live deployment, a clean re-export from BDS or a sanitized structure file must be generated before BDS `/structure load` is invoked.

### C. Block Palette Summary
- **Unique Palette Entries:** 192 definitions across 67 block types.
- **Dominant Structural Blocks:**
  - `minecraft:air`: 26,958 blocks (interior and bounding air)
  - `minecraft:quartz_block`: 5,835 blocks
  - `minecraft:chiseled_quartz_block`: 2,004 blocks
  - `minecraft:quartz_slab`: 1,175 blocks
  - `minecraft:quartz_pillar`: 479 blocks
  - `minecraft:sea_lantern`: 286 blocks
  - `minecraft:white_stained_glass_pane`: 254 blocks
  - `minecraft:quartz_stairs`: 248 blocks
  - `minecraft:iron_block`: 162 blocks
  - `minecraft:jungle_log`: 144 blocks

### D. Interactive Elements and Shop Stall Coordinates
- **Storage Containers:** Rather than standard vanilla wooden chests (`minecraft:chest`), the bank interior uses 69 colored Shulker Boxes:
  - `minecraft:white_shulker_box`: 12
  - `minecraft:light_gray_shulker_box`: 11
  - `minecraft:orange_shulker_box`: 11
  - `minecraft:light_blue_shulker_box`: 10
  - `minecraft:lime_shulker_box`: 10
  - `minecraft:pink_shulker_box`: 8
  - `minecraft:brown_shulker_box`: 7
- **Signs:** 70 `minecraft:wall_sign` blocks, positioned directly above or adjacent to the shulker boxes.
- **Stall Pairing:** 69 distinct stalls were identified by correlating each container coordinate with its overhead sign.
- **Sample Stall Coordinates (Structure-Relative $[l_X, l_Y, l_Z]$):**
  - Stall 01: Container `[3, 1, 21]` (facing 4), Sign `[3, 2, 21]`
  - Stall 02: Container `[3, 1, 24]` (facing 4), Sign `[3, 2, 24]`
  - Stall 03: Container `[3, 1, 27]` (facing 4), Sign `[3, 2, 27]`
  - Stall 10: Container `[8, 1, 7]` (facing 2), Sign `[8, 2, 7]`
  - Stall 20: Container `[24, 1, 7]` (facing 2), Sign `[24, 2, 7]`
  - Stall 30: Container `[29, 1, 21]` (facing 5), Sign `[29, 2, 21]`
- **Entities:** Exactly 20 entities located in `structure.entities`, all `minecraft:painting`. No armor stands or NPC entities are pre-baked in the structure; teller and hologram display markers must be dynamically spawned and registered at commissioning.

---

## 3. Local Addon Manifest & Asset Inventory

The 10 third-party addons specified in `SERVER_SETUP_GUIDE.md` were audited against the repository snapshot. None of the addon binaries, behavior packs, or resource packs are currently present in the repository files.

| Addon Name | Author | Classification | Expected Path(s) | Status in Snapshot | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Bedrock World Border** | myGen | Core Mandatory | `behavior_packs/world_border_bp`, `resource_packs/world_border_rp` | **MISSING** | Referenced in guide; packs not committed |
| **VCMC Voice Chat** | VCMC Team | Core Mandatory | `behavior_packs/vcmc_bp`, `resource_packs/vcmc_rp` | **MISSING** | Companion app/server pack not committed |
| **BedrockAdvancements** | myGen | Core Mandatory | `behavior_packs/bedrock_advancements_bp`, `resource_packs/bedrock_advancements_rp` | **MISSING** | Advancements base engine absent |
| **Server Milestones Pack** | Custom | Core Mandatory | `Server_Milestones.mcpack` | **MISSING** | Achievement expansion pack absent |
| **Raiyon's Dynamic Light** | Raiyon | Core Mandatory | `behavior_packs/raiyons_dynamic_light_bp`, `resource_packs/raiyons_dynamic_light_rp` | **MISSING** | Script API dynamic light absent |
| **The Land Claim Addon** | NasaRemix & Areed | Core Mandatory | `behavior_packs/land_claim_bp`, `resource_packs/land_claim_rp` | **MISSING** | Territory protection pack absent |
| **Clear Glass** | Bedrock Tweaks | Core Mandatory | `resource_packs/clear_glass_rp` | **MISSING** | 16x resource pack absent |
| **Brewing Guide** | DevAV | Core Mandatory | `resource_packs/brewing_guide_rp` | **MISSING** | UI resource pack absent |
| **Twixxel's Stalkers** | PnTMC | Optional Modular | `behavior_packs/stalker_bp`, `resource_packs/stalker_rp` | **MISSING** | Night horror entity pack absent |
| **GraveStones** | Effect99 | Optional Modular | `behavior_packs/gravestones_bp`, `resource_packs/gravestones_rp` | **MISSING** | Death chest pack absent |

### Local Manifests Discovered:
- `src/seed_search/realm/bds_tools/manifest.json`: Pins `@minecraft/server` version **`2.10.0`** with engine version `[1, 26, 50]`.
- Various predictor and seed search test fixtures under `fixtures/bedrock-26.52/` (unrelated to server addons).

---

## 4. Tooling & Runtime Environment

| Tool / Runtime | Discovered Path / Version | Status | Operational Impact |
| :--- | :--- | :--- | :--- |
| **Python** | `/Library/Frameworks/Python.framework/Versions/3.13/bin/python3` (3.13.15) | **AVAILABLE** | Primary inspection and verification harness operational |
| **Node.js** | `/Users/lucasraicu/.nvm/versions/node/v20.20.2/bin/node` (v20.20.2) | **AVAILABLE** | JavaScript execution available |
| **npm** | `/Users/lucasraicu/.nvm/versions/node/v20.20.2/bin/npm` | **RESTRICTED** | Worker sandbox blocks access outside workspace (`EPERM` on `npm-cli.js`) |
| **tsc (TypeScript)** | Not in PATH (`which tsc` returned null) | **MISSING** | Addon TS build will require local repo `devDependencies` or bundled JS |
| **Bedrock Dedicated Server** | `bedrock_server` binary | **MISSING** | Headless BDS qualification requires external test instance |

---

## 5. Compatibility Analysis & Decisions

### A. Shop Container Type: Chest vs. Shulker Box
- **Finding:** The plan specified wall-mounted chests (`minecraft:chest`), but the real bank structure contains 69 colored Shulker Boxes.
- **Decision:** The interceptor and UI logic in Phase 3 should support both `minecraft:chest` and `minecraft:*_shulker_box` block types. Because players can physically open shulker boxes to access internal inventories if not guarded, the protection layer must cancel vanilla container interaction on both block identifiers.

### B. Chat Aliases (`!rich`, `!leaderboard`, `!balance`) vs. Slash Commands
- **Finding:** `@minecraft/server 2.10.0` labels `WorldBeforeEvents.chatSend` as pre-release / experimental.
- **Decision:** Production server settings mandate `allow-cheats=false` and no unstable experimental toggles. Custom commands via `CustomCommand` registration (`/economy:balance`, `/economy:top`, `/economy:shop`) with `cheatsRequired: false` must serve as the authoritative primary interface. The bang-aliases (`!bal`, `!rich`) will be packaged as a conditional adapter that activates only if `chatSend` is exposed by the runtime without errors.

### C. Land Claim Addon Coexistence
- **Finding:** The Land Claim Addon by NasaRemix & Areed is not present in the snapshot.
- **Decision:** The bank's Layer 2 protection script must be completely self-contained, handling block break, block place, explosion, bucket use, and interaction cancellation independently. When the Land Claim pack is provided, an administrative claim for the central bank $(C_X \pm 18, C_Z \pm 20)$ will provide defense-in-depth (Layer 1).

### D. Milestone #8 Advancement Integration
- **Finding:** `BedrockAdvancements` and `Server_Milestones.mcpack` are absent from the snapshot.
- **Decision:** The economy core will maintain an internal persistent completion flag (`milestone_8_awarded`) and emit a standardized scriptevent (`milestones:unlock {"id": 8, "name": "Open for Business"}`). When the milestones pack is supplied at server integration, the adapter will bind to this event.

### E. Exact Item Escrow & Persistence
- **Finding:** Lossless JSON serialization for arbitrary Bedrock ItemStacks (with enchantments, lore, damage, and dynamic properties) is not documented or supported by Bedrock APIs.
- **Decision:** Real ItemStacks will be held in protected vault storage containers within the bank footprint, addressed by stable slot indices, rather than serialized to JSON strings.

---

## 6. Phase 0 Blockers & Missing Inputs

1. **Third-Party Pack Archives:** External packs (`world_border`, `vcmc`, `bedrock_advancements`, `server_milestones`, `land_claim`, etc.) must be supplied by the administrator prior to Phase 5 integration testing.
2. **Clean Bank Structure Deliverable:** The raw `bank.mcstructure` file contains stream buffer artifacts that should be cleanly regenerated from BDS Structure Block or patched using the verified de-chunking tool prior to final distribution.
3. **TypeScript Build Tooling:** npm package compilation inside the isolated sandbox requires vendored dependencies or a standalone build script that does not traverse into `~/.nvm`.
4. **Target BDS Runtime:** An isolated BDS instance (1.26.52.3) on localhost is required for Phase 5 automated qualification.

---

## 7. Executable Next Steps

- **Phase 1 (Build Skeleton & Data Core):**
  - Initialize pack manifests (`economy_bp/manifest.json`, `economy_rp/manifest.json`) with unique UUIDs.
  - Implement versioned world-property ledger and account storage.
  - Implement exact ItemStack escrow container contracts.
- **Phase 2 (Bank Placement & Protection):**
  - Implement idempotent bank commissioning tool using verified coordinates ($X \in [-16, 16], Z \in [-18, 18]$).
  - Implement Layer 2 interaction cancellation for the 69 stall containers and signs.
- **Phase 3 (Exchange & Shops):**
  - Implement NPC teller form (1 diamond = 10 coins, deposit/withdrawal).
  - Implement 10-listing stall UI, pricing (1–9999 coins), and offline seller credit.
- **Phase 4 (Social Features & Integrations):**
  - Implement floating leaderboard display, card item, and Milestone #8 event dispatch.
- **Phase 5 & 6 (Qualification & Packaging):**
  - Validate in disposable BDS environment and generate `Central_Bank_Economy.mcaddon`.
