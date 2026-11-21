# Bedrock Dedicated Server: Production Deployment & Setup Guide
*20-Player Target • 2048×2048 Overworld / 1024×1024 Nether • VCMC Dedicated Server Proximity Voice Chat • BedrockAdvancements • Central Bank & Economy (16 Milestone Entries) • IP Masking • Dynamic Lighting • Console Cross-Play*

---

## Table of Contents
1. [Overview & Prerequisites](#1-overview--prerequisites)
2. [Server Configuration (`server.properties`)](#2-server-configuration-serverproperties)
3. [IP Masking & DDoS Protection (Hiding Your Home IP for Free)](#3-ip-masking--ddos-protection-hiding-your-home-ip-for-free)
4. [Addon Installation & Script Permissions](#4-addon-installation--script-permissions)
5. [Applying the Final Seed & First Boot](#5-applying-the-final-seed--first-boot)
6. [In-Game Configuration (Border & Rules)](#6-in-game-configuration-border--rules)
7. [World Border Rules & Exploit Prevention (Player Policy)](#7-world-border-rules--exploit-prevention-player-policy)
8. [Advancements & Server Milestones (Embedded 8 vs. Target 16)](#8-advancements--server-milestones-embedded-8-vs-target-16)
9. [Recommended Quality-of-Life (QOL) Addons](#9-recommended-quality-of-life-qol-addons)
10. [Client Connection & Cross-Play Guide](#10-client-connection--cross-play-guide)
11. [Host Maintenance & Verification Checklist](#11-host-maintenance--verification-checklist)
12. [Launch Day Preparation, Stopped Paired Backups & Allowlist](#12-launch-day-preparation-stopped-paired-backups--allowlist)

---

## 1. Overview & Prerequisites

This deployment guide operationalizes the active [`MASTER_SEED_BLUEPRINT.md`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/MASTER_SEED_BLUEPRINT.md) specification for a 15–20 player Minecraft Bedrock Dedicated Server (BDS).

> [!NOTE]
> View distance (32 chunks) and 20 concurrent players represent configuration target ceilings rather than certified performance guarantees. Platform support targets all Bedrock editions; phone and iPad touch clients are available for verification pilot testing, but have not been newly tested for this deployment, while console LAN proxies, controller/keyboard input mapping, and external voice apps across diverse platforms remain unverified until tested.

### Core Mandatory Addons:
* **Bedrock World Border** (by *myGen*): Behavior Pack (`.mcpack` / `.zip`) and Resource Pack enforcing 2048×2048 Overworld and 1024×1024 Nether boundaries.
* **VCMC Dedicated Server Voice Chat**: Selected official Bedrock dedicated server pack (`VCMC-SERVER.zip`, Server BP UUID `3960504b-f277-484b-9c7b-c865e19bc50e` v2.2.4; Resource Pack UUID `73f2c582-9ff0-4fc1-a7a7-8c77bb18f44c` v2.2.4) utilizing `@minecraft/server-net` for authenticated relay synchronization with the audio backend.
* **BedrockAdvancements** (by *myGen*): Base engine pack bringing Java-style advancements, toast notifications, and progress trees to Bedrock.
* **Central Bank & Player Economy Pack**: Core economy and trading engine (`economy_bp` UUID `8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d` v1.0.1; `economy_rp` UUID `1c6e5d47-8a9b-4f0e-2d34-5a6b7c8d9e0a` v1.0.1) featuring embedded Milestone Companion tracking the current 8 active server milestones (including "Open for Business"). Replaces and supersedes the legacy standalone 7-milestone companion (`Server_Milestones.mcpack`).
* **Raiyon's Dynamic Light**: Real-time handheld and off-hand dynamic lighting (Script API 1.21+).
* **The Land Claim Addon** (by *NasaRemix & Areed*): Non-invasive UI-based homestead territory protection and chest locking (teleport button removed).
* **Clear Glass** (from *Bedrock Tweaks*): Clean transparent window textures removing default diagonal glare scratches (~50 KB).
* **Brewing Guide** (by *DevAV*): Direct visual potion recipe overlay in the Brewing Stand interface (~200 KB resource pack).

### Optional Modular Addons (Enable / Disable as Desired):
* **(Optional) Twixxel's Stalkers** (by *PnTMC*): Psychological night horror watcher entity (Twixxel's Stalkers 3.0.1); strictly Overworld nighttime only, single global encounter per night with concurrency gating, 14 chase damage (7 hearts), direct eye-contact retreat (Milestone 11), zero destructive block modifications (`canBreakBlocks() === false`, `canOpenDoors() === false`).
* **(Optional) GraveStones** (by *Effect99*): Anti-despawn death chest protection with coordinate tracking key (no teleportation; requires `/gamerule keepInventory true`).

### Platform & Cross-Play Tools:
* **Minecraft Bedrock Dedicated Server (BDS)**: Official binary release (1.21+ / live target 1.26.x).
* **Console Bridge App (for console players)**: *BedrockTogether* (free on iOS/Android).

---

## 2. Server Configuration (`server.properties`)

Stop the server, open `server.properties`, and set the following values:

```properties
# Server Identity & World
server-name=My 20-Player SMP
level-name=world
# Insert your final approved seed here before first boot:
level-seed=

# Gameplay
gamemode=survival
force-gamemode=false
difficulty=normal
allow-cheats=false

# Visual & Simulation Distance
# 32 is the configuration maximum ceiling for Bedrock multiplayer (not a performance guarantee)
view-distance=32

# CRITICAL: Keep tick-distance at 4 (the official BDS factory default).
# 4 chunks = 81 simulated chunks per player. Bumping to 6 more than doubles
# the load to 169 chunks per player (over 3,300 active ticking chunks for 20 players!).
# Leaving this at 4 protects your 20-player server from severe TPS lag.
tick-distance=4

# Offloads visual chunk terrain rendering to client devices
client-side-chunk-generation-enabled=true

# Multi-threading (0 = automatically use all CPU cores on the host machine)
max-threads=0

# Player Capacity (set to 25 to reserve admin slots when 20 players are online)
max-players=25

# Networking & Security
server-port=19132
server-portv6=19133
online-mode=true
allow-list=true
```

---

## 3. IP Masking & DDoS Protection (Hiding Your Home IP for Free)

When hosting from home, **never give out your raw home IP address**. Anyone who has your IP can see your approximate physical location, and a simple network flood (DDoS) can crash your entire household's internet connection.

Because Minecraft Bedrock requires **UDP traffic (port 19132)**, free web reverse proxies (like Cloudflare free CDN or TCPShield) do not work. Below are the two proven options that fully support Bedrock UDP.

### Option A: Playit.gg (Recommended / 2-Minute Setup)
*Best for: Zero technical setup, no credit card, no router port-forwarding needed.*

1. **Download:** Go to [playit.gg](https://playit.gg) and download the free program for your operating system (Windows/Linux/macOS).
2. **Run & Claim:** Run the application. Click the claim link generated in the terminal to bind it to your free Playit account.
3. **Create Bedrock Tunnel:** 
   * In your Playit dashboard, select **Add Tunnel**.
   * Tunnel Type: **Minecraft Bedrock (UDP)**.
   * Local Port: **`19132`**.
4. **Result:** Playit assigns you a public address (e.g. `my-smp.gl.at.ply.gg:38492`).
5. **How Players Connect:** Players enter the domain and the assigned port into Minecraft or BedrockTogether. Your real home IP remains 100% hidden behind Playit’s DDoS-mitigated anycast network.

### Option B: Oracle Cloud Always Free + Rathole (Advanced / Standard Port 19132)
*Best for: Admins who want players to connect via the clean standard port `19132` (or a custom domain like `play.mysmp.com`).*

1. **Create Free Cloud VM:** Sign up for an **Oracle Cloud Always Free** account and launch a free Ubuntu instance (includes 10 TB free monthly bandwidth).
2. **Install Rathole:** Download [Rathole](https://github.com/rapiz1/rathole) (an open-source UDP reverse proxy written in Rust) on both your Oracle VM and your home server PC.
3. **Configure Routing:**
   * On the Oracle Cloud VM (`server.toml`), bind incoming UDP port `19132`.
   * On your home PC (`client.toml`), point Rathole to the Oracle VM.
4. **Result:** Players connect directly to your Oracle VM’s IP on standard port `19132`. Rathole forwards UDP packets to your home PC. Your home IP is never exposed.

*Bandwidth Note:* While normal play typically requires ~5 Mbps during active play, overall stability depends on network routing and host overhead; monitor connection quality under peak concurrency.

---

## 4. Addon Installation & Script Permissions

### Step 1: Install Pack Files
Copy all behavior and resource packs into their respective server directories:

```text
bedrock_server/
├── behavior_packs/
│   ├── world_border_bp/
│   ├── vcmc_server_bp/
│   ├── bedrock_advancements_bp/
│   ├── economy_bp/
│   ├── raiyons_dynamic_light_bp/
│   ├── land_claim_bp/
│   ├── gravestones_bp/ (optional)
│   └── stalker_bp/ (optional)
└── resource_packs/
    ├── world_border_rp/
    ├── vcmc_rp/
    ├── bedrock_advancements_rp/
    ├── economy_rp/
    ├── raiyons_dynamic_light_rp/
    ├── land_claim_rp/
    ├── clear_glass_rp/
    ├── brewing_guide_rp/
    ├── gravestones_rp/ (optional)
    └── stalker_rp/ (optional)
```

> [!IMPORTANT]
> **Do not install the legacy standalone `Server_Milestones.mcpack` (`server_milestones_bp` / `server_milestones_rp`).** The current 8 server milestones (including "Open for Business") are embedded directly inside `economy_bp` (`server-addons/economy/economy_bp`). Installing the legacy standalone pack causes duplicate registration conflicts.

Add the verified UUIDs for all packs into your world configuration files:
* `worlds/<level-name>/world_behavior_packs.json`
* `worlds/<level-name>/world_resource_packs.json`

Key active pack UUIDs and versions:
* **VCMC Dedicated Server BP**: UUID `3960504b-f277-484b-9c7b-c865e19bc50e`, version `[2, 2, 4]`
* **VCMC Resource Pack**: UUID `73f2c582-9ff0-4fc1-a7a7-8c77bb18f44c`, version `[2, 2, 4]`
* **Central Bank & Economy BP**: UUID `8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d`, version `[1, 0, 1]`
* **Central Bank & Economy RP**: UUID `1c6e5d47-8a9b-4f0e-2d34-5a6b7c8d9e0a`, version `[1, 0, 1]`

### Step 2: Enable Script API Modules
The selected deployment uses the dedicated **VCMC Server** variant (`VCMC-SERVER.zip`, source SHA-256 `76ccd7d1e1f0dc5efdb5530399c2c249fe65279454f2a3b96709e30d8b48bb91`), which relies on `@minecraft/server-net` for authenticated relay synchronization with the voice server backend.

> [!NOTE]
> Distinguish this dedicated Server variant from the separate VCMC World overlay variant and older test harnesses (such as `full_stack.py`, which targeted the World overlay without server-net). Do not claim the dedicated Server variant is already qualified across all harnesses; rather, configure the task-scoped module permissions necessary for its operation.

Per the official Microsoft [Bedrock Server Scripting Documentation](https://learn.microsoft.com/en-us/minecraft/creator/documents/bedrockserver/scripting?view=minecraft-bedrock-stable), module permissions can be configured globally or scoped to specific script modules by placing configuration files in subfolders named after the script module's UUID (from its `manifest.json`):

1. **Default Module Permissions (`config/default/permissions.json`):**
   Grant standard, non-networked script modules to all general addons by default:
   ```json
   {
     "allowed_modules": [
       "@minecraft/server",
       "@minecraft/server-ui"
     ]
   }
   ```
   *Do NOT grant `@minecraft/server-net` in the default permissions file, as doing so would provide unneeded outbound network capabilities to every installed addon.*

2. **Scoped VCMC Script Module Permissions (`config/e1bcc5eb-5c3f-4b21-bd19-165642d62b24/permissions.json`):**
   As declared in `server-addons/compatibility/dedicated/vcmc-server/manifest.json`, the VCMC dedicated server script module has UUID `e1bcc5eb-5c3f-4b21-bd19-165642d62b24`. Configure network access strictly for this specific module:
   ```json
   {
     "allowed_modules": [
       "@minecraft/server",
       "@minecraft/server-ui",
       "@minecraft/server-net"
     ]
   }
   ```

*(Note: This specifies the target deployment configuration; no claim is made that actual server deployment permissions or live runtime files were modified during this guide task).*

The compatibility candidates target approved Beta APIs on BDS **1.26.52.3**. Beta APIs must be enabled on the server for Script API functionality.

### Step 3: Grant Operator Permissions
In the root `permissions.json` file of the server, add your Xbox User ID (XUID) as an operator:

```json
[
  {
    "permission": "operator",
    "xuid": "YOUR_XUID_HERE"
  }
]
```
*(Your XUID is displayed in the server console log when you connect).*

---

## 5. Applying the Final Seed & First Boot

1. **Gracefully Stop Server:** Ensure the server is fully shut down and verify process termination before modifying world files or seed properties.
2. **Existing World Handling (No Casual Deletion / No Unauthorized Wipe):**
   * Determine `level-name` from `server.properties` (e.g. `level-name=world`).
   * **Never casually delete, wipe, or reseed an existing world.** No world wipe is authorized without an explicit verified paired backup and independent administrative review.
   * If `worlds/<level-name>` exists from prior testing or development, first execute an authoritative stopped paired backup (with full pack/config state and SHA-256 hash manifest). Then conduct a separate, concrete seed and world review before deciding whether to archive or retire that world state.
   * If generating a new production world from the final seed, set a new, distinct `level-name` in `server.properties` (or move the verified archived world safely outside the server directory), preserving prior test data intact.
3. **Configure Final Approved Seed:**
   * In `server.properties`, verify and configure the approved seed:
   ```properties
   level-seed=YOUR_FINAL_SEED_HERE
   ```
4. **Boot and Initial Generation:** Start the server to generate the world and load the behavior/resource packs.

---

## 6. In-Game Configuration (Border & Rules)

Connect to the server with your operator account. Run these commands directly in chat or via the server console:

### 1. General Game Rules
```mcfunction
/gamerule playerssleepingpercentage 25
/gamerule showcoordinates true

# ONLY run this if using the optional GraveStones addon:
# /gamerule keepInventory true
```
*(With 20 players, 5 players sleeping passes the night instead of requiring unanimous sleep. `keepInventory true` is only needed if GraveStones is installed to transfer items into graves behind the scenes).*

### 2. World Border Configuration (2048 × 2048 Overworld / 1024 × 1024 Nether)
Replace `<CX>` and `<CZ>` with the certified blueprint centroid for your chosen seed:

```mcfunction
# 1. Enable Overworld and Nether borders
/scriptevent worldborder:enable overworld
/scriptevent worldborder:enable nether

# 2. Set Overworld to 2048x2048 blocks (half-extent: 1024 / 16 = 64 chunks)
# Replace <CX> <CZ> with your certified Overworld center coordinates
/scriptevent worldborder:size overworld 64
/scriptevent worldborder:center overworld <CX> <CZ>

# 3. Set Nether to 1024x1024 blocks (half-extent: 512 / 16 = 32 chunks)
# Replace <NETHER_CX> <NETHER_CZ> with the 8:1 scaled integer center (floor(CX/8), floor(CZ/8))
/scriptevent worldborder:size nether 32
/scriptevent worldborder:center nether <NETHER_CX> <NETHER_CZ>

# 4. Enforce safe teleport and block interaction protection outside the border
/scriptevent worldborder:action all teleport
/scriptevent worldborder:interaction all on

# 5. Enable a 25-block boundary warning wall and verify status
/scriptevent worldborder:warning all on
/scriptevent worldborder:warndistance all 25
/scriptevent worldborder:status
```

---

## 7. World Border Rules & Exploit Prevention (Player Policy)

While the addon technically enforces boundaries via physics knockbacks and teleport scripts, players will inevitably attempt to test the limits.

### How the Addon Handles Exploit Attempts
* **Ender Pearls & Chorus Fruit:** If a player throws a pearl through the particle wall, the moment they arrive on coordinates outside the boundary, the script immediately detects the violation and **teleports them back inside facing inward**.
* **Vehicle / Bed Glitches:** If players push a boat or minecart across the border line or place a bed so the wake-up tile pushes them outward, the addon's `interaction on` setting disables block breaking and container opening outside, and dismounting immediately triggers the teleport rebound.
* **The Nether Portal 8:1 Traversal Trap:**
  * $1\text{ block in the Nether} = 8\text{ blocks in the Overworld}$.
  * The Overworld border radius is $1{,}024\text{m}$. That means an Overworld border coordinate ($X = C_X \pm 1024$) maps to only **$X = C_X/8 \pm 128$ in the Nether**.
  * Because our playable Nether border is $1{,}024 \times 1{,}024$ (radius $512\text{m}$), players can legally walk out to Nether coordinate $X = C_X/8 \pm 300$ inside the Nether.
  * **Warning:** If a player builds a portal at Nether $X = C_X/8 \pm 300$, stepping through will generate an Overworld exit portal at $X = C_X \pm 2400$ (**outside the Overworld border**).
  * The instant they load into the Overworld, the addon detects they are out of bounds and **snaps them back inside to $X = C_X \pm 1020$**. They will be stranded inside, separated from their portal, and unable to return.

---

### Official Server Boundary Rules (Copy-Paste to Discord `#rules`)

```markdown
### 🌐 Server World Border & Exploit Rules

1. **The Border is Final:**
   * The playable world is strictly bounded to **2048×2048 in the Overworld** and **1024×1024 in the Nether**.\
   * Any attempt to deliberately bypass, breach, or glitch through the particle border via Ender Pearls, Chorus Fruit, vehicles (boats/minecarts), beds, or desync exploits is strictly prohibited.

2. **Nether Exploration & Portal Linking (The 8:1 Ratio):**
   * The Nether is 100% open and explorable across its entire **1024×1024 boundary**.\
   * However, because 1 Nether block = 8 Overworld blocks, any portal built beyond **±128 blocks from the Nether Center** will exit outside the 2048×2048 Overworld border.
   * If you ignite a portal in the deep Nether, the Overworld border will snap you back inside, leaving your portal stranded outside. To return safely to the Overworld, use portals built within **±128 blocks of center**.

3. **Illegal Land & Loot:**
   * Any terrain, structures, or loot generated outside the particle wall are off-limits. Any items acquired past the boundary will be confiscated and deleted.

4. **Desync / Teleport Loop Protocol:**
   * If network lag or an accidental collision causes you to get stuck in a visual teleport loop at the border wall, relog immediately or ping an Admin in `#server-help` to reset your coordinates to the central town spawn.
```

---

## 8. Advancements & Server Milestones (16 Source Entries)

The server runs **BedrockAdvancements** by *myGen* alongside the custom milestone system embedded within the **Central Bank & Player Economy** pack (`economy_bp`).

* **BedrockAdvancements Engine:** Pre-loaded standard survival progression steps, The Book of Advancements (crafted with Book + 4 Amethyst Shards), on-screen toasts, and chat announcements.
* **Embedded Server Milestones Companion:** Injects the dedicated **"Server Milestones"** (`server_milestones`) tab.

### The Original 8 Embedded Milestones:

| # | Milestone ID | Milestone Name | Frame | Trigger Condition & Logic |
| :-: | :--- | :--- | :---: | :--- |
| **1** | `welcome_to_smp` | **"Welcome to the SMP"** | `task` | Join the world and enter starter town (Overworld radius $\le 64\text{m}$ of $(C_X, C_Z)$). |
| **2** | `loud_and_clear` | **"Loud & Clear"** | `task` | Link account to VCMC proximity voice chat (`/vcmc:verify` completed / relay sync). |
| **3** | `night_owl` | **"Night Owl"** | `task` | Sleep in a bed and help skip the night under the 25% sleep rule (confirmed dawn transition). |
| **4** | `staking_your_claim` | **"Staking Your Claim"** | `goal` | Sleep in a bed at your own homestead outside town ($> 200\text{m}$ from $(C_X, C_Z)$). |
| **5** | `edge_of_known_world` | **"Edge of the Known World"** | `challenge` | Discover and approach the Overworld border ($|X - C_X| \ge 1{,}014\text{m}$ or $|Z - C_Z| \ge 1{,}014\text{m}$). |
| **6** | `bounced_back` | **"Bounced Back"** | `task` | Safely repelled by the world border particle wall (`worldborder:action:teleport`). |
| **7** | `nether_frontier` | **"Nether Frontier"** | `challenge` | Reach outer edge of the Nether boundary ($|X_{nether} - C_{X}/8| \ge 504\text{m}$ or $|Z_{nether} - C_{Z}/8| \ge 504\text{m}$). |
| **8** | `open_for_business` | **"Open for Business"** | `goal` | List your first item lot for sale in a Central Bank market stall (`server_milestones:open_for_business`). |

> [!NOTE]
> The standalone `Server_Milestones.mcpack` is legacy and superseded. Do not install it; All 16 milestone entries are embedded and registered directly by `economy_bp`; runtime/client qualification is separate from catalog registration.

### Additional Milestones 9–16 (Catalog and Producers Implemented; Qualification Pending):

The source now includes the additional eight entries and their financial, request, restock and vendor retry/acknowledgement bridges. Source tests verify the 500-coin thresholds and five distinct completed requests with the same poster allowed. **Catalog registration and passing source tests do not certify actual device presentation or every native encounter. Nothing in this guide authorizes production deployment.**

| # | Milestone | Qualification Specification |
| :-: | :--- | :--- |
| **9** | **Market Maker** | 500 verified delivered gross sales coins. |
| **10** | **Special Delivery** | First fulfilled eligible special request, reward committed. |
| **11** | **Don't Blink** | Genuine Overworld Stalker direct eye-contact retreat with qualified vendor encounter proof, not timeout or debug. |
| **12** | **Central Banker** | 500 verified wealth coins (available balance + pending earnings + funded request rewards). |
| **13** | **Back in Stock** | First delivered sale of an auto-refilled stock bundle. |
| **14** | **Help Wanted** | Own request fulfilled and paid by another player (supports offline posters). |
| **15** | **Reliable Courier** | 5 distinct completed Special Requests; the same poster is allowed. |
| **16** | **Back from the Dead** | First key use successfully releases own nonempty grave contents (`economy:grave_key_released`). |

*Implementation Status:* The extended catalog and producers, Daily/Mega lottery services and 20-column assignment are implemented in the development source. Component/native evidence has defined limits: arena golden-heart knockout safety, actual maps, final integrated performance/recovery and client acceptance remain incomplete. Consult the current qualification report and `CODEX_HANDOFF.md`; build success is not production or all-device certification. Live deployment still requires its separate review.

---

## 9. Recommended Quality-of-Life (QOL) Addons

### 1. Raiyon's Dynamic Light (Visual Exploration)
* **What it Does:** Holding a torch, lantern, soul torch, or glowstone in the main hand or off-hand casts moving real-time illumination (Light Level 14–15).
* **Sneak-to-Place:** Crouching while holding an off-hand torch allows instant block placement on cave walls without swapping items.
* **Miner's Helmets:** Craftable headgear providing hands-free light.
* **Engine Safe:** Uses modern `@minecraft/server` scripting instead of laggy command blocks, leaving zero ghost blocks and causing no server tick delay.

### 2. The Land Claim Addon (by NasaRemix & Areed)
* **What it Does:** Provides non-invasive homestead territory protection in our compact 2048×2048 Overworld.
* **Overworld Only Policy:** Land claims are strictly restricted to the Overworld (`minecraft:overworld`). The Nether and The End remain 100% unclaimed public wilderness.
* **No-Teleport Patch (Pure Survival):** The "Teleport to Claim" button shown in the addon's gallery is **completely removed from the UI form**. Players are strictly required to travel by foot, horse, minecart, or Nether ice-boat highways—eliminating magic warp shortcuts.
* **Player Flow:** Players mark two opposite corners using a claim wand (Clock/Feather) to establish a particle-bounded homestead.
* **Visuals & Identity:** When anyone enters a claim, boundary particles briefly flash on entry, and an on-screen title displays the claim name (`Entering: [Name]`).
* **Security:** Blocks strangers from breaking/placing blocks, locks all containers (chests, barrels, furnaces), and prevents creeper explosions from damaging claimed builds.
* **Team Invites:** Opening the claim GUI displays a dropdown list of currently online players, letting owners assign Builder, Container Access, or Co-Owner roles with one click.

### 3. Clear Glass (from Bedrock Tweaks)
* **What it Does:** Replaces default vanilla glass and stained glass textures with clean, transparent textures by removing the diagonal white glare streaks across the center of blocks.
* **Impact:** Windows, glass domes, and modern buildings look crystal clear without obstructing your view of the landscape.
* **Lightweight:** Pure 16x vanilla resource pack (~50 KB), zero performance overhead on mobile or consoles.

### 4. Brewing Guide (by DevAV)
* **What it Does:** Overlays a visual recipe and ingredient tree directly inside the Brewing Stand interface.
* **Convenience:** Displays how to brew every potion and ingredient modifiers without alt-tabbing to external wikis.
* **Lightweight:** Pure UI resource pack (~200 KB), zero CPU overhead, works seamlessly on mobile, PC, and consoles.

### 5. (Optional) GraveStones (by Effect99) — Survival Death Protection
* **What it Does:** When a player dies, a locked gravestone spawns at their exact death coordinates holding all their items safely.
* **No Teleportation:** Players receive a **Grave Key** displaying coordinates and distance in meters. Players **cannot** teleport; they must make the corpse run back on foot to retrieve their items.
* **Lava & Void Proof:** Prevents gear from burning in lava or falling into the End void ($Y=1$ safety platform).
* **Anti-Theft:** Only the player holding the unique key can unlock the grave.
* **Engine Rule Requirement:** Requires `/gamerule keepInventory true`. The engine rule is used purely behind the scenes to transfer items into the grave without spilling on the ground; **players still respawn naked with an empty inventory**.
* **Modular / Optional:** If you prefer pure vanilla death penalties (where items drop on the ground and can despawn after 5 minutes), leave this addon uninstalled and keep `keepInventory false`.

### 6. (Optional) Twixxel's Stalkers (by PnTMC) — Psychological Night Horror
* **What it Does:** Introduces a rare, eerie watcher entity that silently observes players at night from afar (behind trees, ridge lines, or through base windows) and disappears when stared at.
* **Multiplayer Dynamics & Lifecycle (Actual Vendor Scripts):**
  * **Strict Nighttime & Overworld Policy:** Restricted exclusively to `minecraft:overworld` during the Minecraft night cycle (ticks 12500–23499).
  * **Single Global Encounter Per Night:** The server policy (`server-policy.js`) enforces `MAX_GLOBAL_ENCOUNTERS_PER_NIGHT = 1`, managed by `EncounterLifecycleManager` and persisted via world dynamic property `stalkers:encounter_lifecycle_v1`. Concurrency gating prevents any second encounter while one is active, and day/night transitions reset the allowance. It will never spawn multiple stalkers across the server.
  * **Zero Destructive Block Modifications:** Strict safe-house policy enforces `canBreakBlocks() === false`, `canOpenDoors() === false`, `canPlaceFences() === false`, and `canBreakIce() === false`. Stalkers cannot break blocks, phase through solid walls, or open closed doors. Closing wooden doors, trapdoors, or fence gates keeps players physically safe.
  * **Damage Calibration:** Chase damage is configured to 14 (7 hearts). Unarmored players drop to 3 hearts; armor mitigates incoming damage.
  * **Player Defense & Retreat Semantics:**
    * *No Player-Initiated Physical Repulsion:* Stalkers 3.0.1 contains no player-initiated physical repulsion (`stalkRepel` is an internal mechanic that teleports the player away, not repulsion of the entity; despawn timeouts or proximity triggers do not constitute repulsion).
    * *Eye-Contact Retreat:* Genuine player-induced retreat occurs via sustained direct crosshair eye-contact stare: cave stalker (~30 ticks) and tree peek (~40 ticks) trigger an audited retreat event (`economy:stalker_eye_contact_retreat` for Milestone 11).
    * *No Weapon Slaying / XP Drops:* The vendor script does not support player weapon slaying (bows, crossbows, or melee weapons do not deal health-bar lethal damage or drop XP). Unsupported claims of weapon kills or custom hit-event vanish scripts are ungrounded in vendor code.
    * *Despawn on Daylight / Sleep:* Daybreak or passing the night via bed sleep immediately despawns active stalker entities.
  * **Admin Emergency Command:** If an active stalker ever bugs out or an admin needs to banish it instantly:
    ```mcfunction
    /kill @e[type=pntmc:stalker]
    ```

---

## 10. Client Connection & Cross-Play Guide

Share these instructions with players based on their hardware.

> [!NOTE]
> All Bedrock platforms are targeted. Phone (iOS/Android) and iPad touch devices are available for validation testing, but have not been newly tested for this specific build. Console connections via LAN proxy, controller/keyboard input mapping, and external VCMC companion voice apps across different operating systems remain unverified until formally tested.

### A. Windows PC, Android, and iOS Players
1. Open Minecraft Bedrock.
2. Select **Play** → **Servers** → scroll to the bottom and click **Add Server**.
3. Enter your server's **Server Name**, **IP Address** (or your Playit/Oracle tunnel domain), and **Port** (e.g. `19132` or your Playit port).
4. Click **Play** or **Save**.

### B. Console Players (PlayStation 4/5, Xbox, Nintendo Switch)
Console platforms restrict direct IP connections. Players can connect via the free **BedrockTogether** app:

1. **Download the App:** Install **BedrockTogether** (free on iOS App Store & Google Play). *(Alternatives: MC Server Connector, MC LAN Proxy, MCXboxBroadcast).*
2. **Wi-Fi Connection:** Connect the mobile device running the app to the **same Wi-Fi network** as the console.
3. **Configure the App:**
   * Enter your server's **IP Address** (or Playit domain).
   * Enter the **Port** (e.g. `19132` or your assigned Playit port).
   * Tap **Watch Ad and Run**.
4. **Join on Console:**
   * On your PlayStation/Xbox/Switch, launch Minecraft and go to **Play** → **Friends** (or **Worlds**).
   * Look under **LAN Games**. The server will appear automatically.
   * Click to join.
   * *(Once the world loads, the player can safely close the phone app).*

### C. Setting Up VCMC Proximity Voice Chat
1. Download the **VCMC App** on PC, Android, or mobile device.
2. Open the app and connect to your server's designated room.
3. Copy the personal verification command from the app (e.g., `/vcmc:verify <code>`).
4. Paste that command into Minecraft chat. Proximity audio will activate via the authenticated server relay.

---

## 11. Host Maintenance & Verification Checklist

- [ ] `server.properties` verified: `view-distance=32`, `tick-distance=4`, `max-players=25`, `max-threads=0`, `level-name` noted.
- [ ] IP Masking active (Playit.gg tunnel active OR Oracle Cloud + Rathole reverse proxy active).
- [ ] Task-scoped Script API modules granted: default modules (`@minecraft/server`, `@minecraft/server-ui`) in `config/default/permissions.json`, with `@minecraft/server-net` strictly scoped to VCMC script module in `config/e1bcc5eb-5c3f-4b21-bd19-165642d62b24/permissions.json`.
- [ ] Final seed set in `server.properties` with verified paired backup of any prior world state, following concrete seed/world review (no casual world wipes).
- [ ] Operator XUID added to root `permissions.json`.
- [ ] In-game setup executed:
  - [ ] `/gamerule playerssleepingpercentage 25` applied.
  - [ ] `/scriptevent worldborder:size overworld 64` applied with center `<CX> <CZ>`.
  - [ ] `/scriptevent worldborder:size nether 32` applied with center `<CX/8> <CZ/8>`.
  - [ ] `/scriptevent worldborder:status` verified in console/chat.
- [ ] Addons loaded:
  - [ ] Bedrock World Border (myGen) active.
  - [ ] VCMC Dedicated Server variant active (`VCMC-SERVER.zip`, UUID `3960504b-f277-484b-9c7b-c865e19bc50e`).
  - [ ] BedrockAdvancements (base pack) active.
  - [ ] Central Bank & Economy (`economy_bp` / `economy_rp`) active with all 16 milestone entries visible in Book of Advancements; verify actual grants and saved acknowledgements separately.
  - [ ] Raiyon's Dynamic Light active.
  - [ ] The Land Claim Addon (NasaRemix & Areed) active.
  - [ ] Clear Glass resource pack active.
  - [ ] Brewing Guide (DevAV) resource pack active.
  - [ ] *(Optional)* GraveStones (Effect99) active with `/gamerule keepInventory true`.
  - [ ] *(Optional)* Twixxel's Stalkers (PnTMC 3.0.1) active (Overworld only, 1 encounter/night limit, 14 chase damage, eye-contact retreat verified).
- [ ] Boundary rules posted to server Discord `#rules`.
- [ ] Terrain exploration candidates flown inside 2048×2048 boundary with observed chunk coverage verified prior to launch day.
- [ ] `allow-list=true` enabled in `server.properties` and player Gamertags added.
- [ ] Stopped-server paired backup procedure verified: BDS stopped, paired world + packs + configs archived with SHA-256 hash manifest, and disposable restore verified.

---

## 12. Launch Day Preparation, Stopped Paired Backups & Allowlist

To ensure operational stability and prevent world corruption or griefing, implement these three operational procedures:

### 1. Pre-Generating Chunks (Mitigating Initial Generation Spikes)
* **The Problem:** On launch day, 20 players joining simultaneously and exploring in different directions trigger heavy procedural terrain noise, biome calculation, cave generation, and structure placement. Generating chunks concurrently on the fly spikes CPU usage and can severely drop server TPS.
* **The Generation Strategy:** The playable Overworld is bounded to **2048×2048** (128 chunks across, representing a candidate area of up to 16,384 total chunks). An operator can traverse this area before opening the server to players to generate terrain beforehand.
* **Candidate Exploration Procedure & Observed Coverage Verification:**
  1. Log in with your Operator account before opening the server to general players.
  2. Switch to Spectator or Creative mode: `/gamemode creative`.
  3. Fly across the $2048 \times 2048$ candidate bounding box (from $C_X - 1000$ to $C_X + 1000$), traversing along systematic flight paths (e.g. 128-block grid lanes across $X$ and $Z$).
  4. **Require Observed Coverage Proof:** Do not assume that completing a flight grid automatically generates every one of the 16,384 chunks. Chunks are written to LevelDB storage in `worlds/<level-name>/db/` as they are loaded and ticked. Operators should verify observed coverage proof (such as inspecting generated LevelDB chunk keys or observing terrain presence across boundary quadrants) rather than treating pregeneration as an unverified automatic guarantee.

* **Horizon Rendering & RenderDragon:**
  * Bedrock uses the native C++ **RenderDragon** graphics engine. Third-party Java mods (*Bobby*, *Distant Horizons*) cannot run as Bedrock addons, and client memory-injection mods break console cross-play and fail on BDS.
  * Setting **`view-distance=32`** in `server.properties` and enabling **`client-side-chunk-generation-enabled=true`** configures an upper visual distance target ceiling (theoretically up to ~512 blocks). However, client devices, memory limits, and platform throttles vary widely; setting this value does not guarantee a full 512-block visual radius or ensure sustained client CPU/frame-rate performance across all devices.

### 2. Stopped-Server Paired-Backup Procedure (Consistent State & Integrity)

> [!CAUTION]
> **Live/Online Backup State & Stopped Paired Requirement:**
> BDS writes continuously to LevelDB databases (`worlds/<level-name>/db/`). Capturing a running world folder using uncoordinated live archive commands (`tar`, `zip`) is not established to produce a consistent or recoverable state, as open journal files and active compaction can lead to torn writes or database corruption unless a qualified, coordinated live backup mechanism is employed (which is not part of our operational procedure). Furthermore, archiving the world folder in isolation without exact paired behavior packs, resource packs, configurations, and identity lists produces an unverified, potentially desynchronized restore state.
> For this deployment, our operational standard strictly requires the verified stopped-server paired-backup procedure detailed below before any maintenance, migration, or public launch. Speculative automated scripts with unattended deletion pruning are strictly prohibited.

#### Authoritative Stopped Paired-Backup Lifecycle:

1. **Gracefully Stop the BDS Process / Container:**
   * Issue the graceful `stop` command in the BDS server console (or send `SIGTERM` to the container).
   * **Verify Process Termination:** Confirm via process table (`pgrep bedrock_server`) or container status (`docker inspect`) that the server process has completely exited. Do not proceed until LevelDB file locks and file descriptors are fully released.

2. **Dynamically Determine Active Level Name:**
   * Read `server.properties` to extract `level-name` (e.g. `level-name=world`). Never hardcode or assume `worlds/world`. The target directory is `worlds/<level-name>`.

3. **Preflight Storage Check:**
   * Verify adequate free disk space on the backup destination storage before copying. If disk space is insufficient, abort immediately to avoid truncated archives.

4. **Capture Paired World & Configuration Artifacts:**
   A complete restore point requires capturing the world along with its exact dependencies and server configuration:
   * **Full World Directory:** `worlds/<level-name>/`
   * **Exact Behavior Packs:** `behavior_packs/`
   * **Exact Resource Packs:** `resource_packs/`
   * **World Pack Bindings:** `worlds/<level-name>/world_behavior_packs.json` and `worlds/<level-name>/world_resource_packs.json`
   * **Server Configuration:** `server.properties`
   * **Permissions & Configurations:** `permissions.json`, `allowlist.json`, and the complete `config/` tree (capturing both `config/default/permissions.json` and pack-specific subfolders such as `config/e1bcc5eb-5c3f-4b21-bd19-165642d62b24/permissions.json`)

5. **Generate SHA-256 Checksum Manifest:**
   * Compute SHA-256 cryptographic hashes for the paired archive and every included critical artifact.
   * Write the hashes to a dedicated manifest file (e.g., `backup_<timestamp>.sha256`).

6. **Archive Validation & Preservation:**
   * Test the integrity of the generated archive file before completing the backup.
   * **Never prune or overwrite the last known-good backup.** Retain existing verified restore points. If process shutdown, copying, or hash calculation encounters any error, reject the backup, preserve previous backups, and investigate before restarting.

7. **Disposable Paired Restore Verification:**
   * Before certifying any backup as a production restore point, perform a trial restore into an isolated disposable test instance.
   * Verify database integrity, account identities, pack version parity, and economy ledger balances in the restored instance.

8. **Restart & Rollback Review:**
   * Once the backup is verified and stored safely, restart the BDS process.
   * If a restoration is required due to corruption, follow an explicit rollback review: stop the server, restore the verified paired archive, validate SHA-256 checksums, and confirm integrity before bringing the server back online.

*(Note: No server stop, restart, or backup was executed during this documentation task).*

### 3. Server Allowlist / Whitelist Security
Automated port-scanning bots constantly scan Playit.gg tunnels and public UDP ports looking for open Bedrock servers to join, spam chat, or drop illegal items. Enforcing an allowlist guarantees only invited players can enter.

* **Step 1: Enable in `server.properties`:**
  ```properties
  allow-list=true
  ```
* **Step 2: Add Players via Console or In-Game:**
  As Operator, add each friend by their official Xbox Gamertag:
  ```mcfunction
  /whitelist on
  /whitelist add GamerTag1
  /whitelist add GamerTag2
  /whitelist list
  /whitelist reload
  ```
* **Step 3: Direct File Editing (`allowlist.json`):**
  Alternatively, populate the root `allowlist.json` file directly while the server is stopped:
  ```json
  [
    {
      "name": "FriendGamertag1",
      "ignoresPlayerLimit": false
    },
    {
      "name": "FriendGamertag2",
      "ignoresPlayerLimit": false
    }
  ]
  ```
* **Result:** Handshakes from unlisted Gamertags or network crawlers are instantly dropped at the network boundary with the message *"You are not whitelisted on this server!"* Only approved players can connect.


### Current civic structure placement (packs1.0.7, October28)

Use `/economy:admin → Structure Placement` for Arena, Lottery Gazebo and Nether Portal Hub. **Place new** actually loads the structure and registers it after checking the footprint/claims; **Register existing** checks a previously loaded structure. Enter **Center X / Base Y / Center Z** plus rotation, not the minimum corner. On the current flat world use baseY4forarena/gazebo and baseY3forNetherhub. Stand outside the clear, level, loaded footprint before confirming. Town corner marking remains in Town & Civic Structures. Arena geometry still requires restart to load and its combat qualification remains gated. See `reviews/civic-admin-placement-2026-10-28/README.md` for the full current operator guide and evidence.


### Active runtime after the26.60migration

Current framework source/packages are versioned under `server-framework/1.26.60.6/`; the old framework is frozen under `server-framework/1.26.52.3/`. The active Creative/day test server is `minecraft-framework-1.26.60.6-test-20261028` at the same private address/443. Old hardcoded deployment scripts target older worlds; use the version-specific deployment receipts, preserve world copies and never downgrade the new DB. Economy pack1.1.0includes32auctionpearls. Automated checks passed; actualiPadjoin/admin-menu acceptance remains pending. See the new framework README and feature matrix.
