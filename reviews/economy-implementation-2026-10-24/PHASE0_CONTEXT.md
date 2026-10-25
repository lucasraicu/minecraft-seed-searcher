# Central Bank & Player Economy — full implementation and release plan

Revision 2 • 2026-10-24 • Gemini High critiques reconciled; proposed for implementation approval

## 1. Outcome and scope

Build the complete native Bedrock economy addon, not a reduced MVP: centered bank placement, two-layer protection, diamond/coin teller, persistent player shops, offline seller payments, chat and physical leaderboards, floating display, portable bank card, stock recovery, administrative tools, and milestone #8. Deliver installable behavior/resource packs together as `Central_Bank_Economy.mcaddon`, separate `.mcpack` files, BDS installation ZIP, source, reproducible build instructions, and verification report.

Implementation phases are dependency order, not feature deferrals. Completion means every feature below is implemented and tested on the repository's server target. A package that builds but has untested gameplay or missing integrations is a release candidate, not a completed server-ready delivery.

This document authorizes nothing by itself. After the reviewed plan is approved, implement and package within its scope. Live-server installation, world replacement, public hosting, seed searches, and restarting existing services are separate from building/testing the pack.

## 2. Repository contract and compatibility

The user confirmed that current repository specifications and `SERVER_SETUP_GUIDE.md` apply.

| Setting | Required target / evidence |
| --- | --- |
| Edition/runtime | Bedrock 26.52, BDS **1.26.52.3**; README and MASTER_SEED_BLUEPRINT |
| Host | Bedrock Dedicated Server, 15–20 active players; max-players=25 for admin capacity |
| World | 2048×2048 Overworld, 1024×1024 Nether; certified centroid CX,CZ supplied at installation |
| Gameplay | Survival, normal difficulty, tick-distance=4, online-mode=true, allow-list=true |
| Cheats | Production guide says allow-cheats=false; preserve this unless an explicit incompatibility is resolved |
| Existing Script API evidence | Repository BDS extraction manifest pins @minecraft/server **2.10.0**; use as starting compatibility evidence, not proof of every economy API |
| Claims | The Land Claim Addon by **NasaRemix & Areed**, Overworld only, no-teleport policy |
| Advancements | **BedrockAdvancements by myGen**, existing Server Milestones pack with seven milestones |
| Other required coexistence | myGen World Border, VCMC, Raiyon's Dynamic Light, Clear Glass, DevAV Brewing Guide |
| Optional coexistence | Effect99 GraveStones; PnTMC Twixxel's Stalkers |
| Existing bank | `server-addons/economy/economy_bp/structures/bank.mcstructure` exists; proposed 33×32×37 dimensions still require parsing and in-game verification |

Do not use the creative/cheats-enabled, one-player extraction POC configuration as production configuration. Reuse its pinned BDS runtime only in disposable test worlds. No predictor/native seed-search changes.

Phase 0 records exact installed third-party pack versions, UUIDs, hashes, licenses, API dependencies and pack order. The setup guide identifies addon names but is not proof that their binaries or integration APIs are installed. Inspect available local assets; if required packs are unavailable, continue independent work and record the exact outstanding integration dependency. Never fabricate event names or mark an untested adapter working.

Pin compatible TypeScript declarations, build tooling, @minecraft/server-ui and manifests after checking the actual BDS runtime. No automatic game/API upgrade or experiments toggle. Latest web documentation may describe APIs newer than the pinned runtime.

### Compatibility decisions that must be settled in Phase 0

- **Chat aliases:** retain `!rich`, `!leaderboard`, `!balance`, `!bal`, `!bank`, `!shop` in the feature requirements. Test chat interception on the pinned version; current documentation labels `chatSend` pre-release. Also provide namespaced `/economy:*` commands and UI entry points. If exact bang aliases need experimental APIs, report the conflict and obtain a choice before claiming full feature completion; do not silently remove aliases or enable experiments.
- **Cheats/operator access:** verify supported custom-command permissions and `cheatsRequired:false`, including non-player command origins. Use Script API operations where supported. Test placement and maintenance with production cheats disabled; if unsupported, document the smallest required setup change for approval.
- **Claims:** inspect supported per-location/public interaction exceptions. Public UI access must coexist with denied physical container access. A generic “trust every player with containers” setting is unacceptable. If a bridge/patch is necessary, identify exact version, license and owned patch before implementation.
- **Milestones:** inspect actual registration/award API and pack format. Add #8 without replacing #1–7. A local completion flag alone does not satisfy the external advancement integration.
- **Persistence:** prove real ItemStack escrow, reconnect identity and save/restart behavior before depending on them. No claim of database-style atomic commits across Bedrock inventories and properties.


## 7. Verification and release acceptance

Unit tests validate pure rules and failure transitions; they do not replace Bedrock gameplay tests. Qualification has two explicit gates: (A) automated unit and headless real-BDS script tests, and (B) a staged client checklist with at least two real authenticated test players for concurrent UI/inventory cases plus controller/touch coverage. Both are required for server-ready certification. A headless command does not log in real players, and mocked player tests cannot satisfy gate B. Use the real pinned BDS and disposable worlds. Reuse installed runtime if present; no new seed search. Capture logs, source/asset hashes, test matrix and exact configurations.

| Area | Required acceptance |
| --- | --- |
| Build/install | Locked clean build; valid manifests and unique UUIDs; correct JS entry/dependencies; archives import; BP/RP linked; no new content errors |
| Structure | Actual bank dimensions, all block states/interior preserved; exact centroid offsets; correct ground placement; interrupted/double setup does not overwrite a commissioned bank |
| Claims/protection | Full addon stack; survival break/place/explosion/bucket/fire/piston/hopper/minecart tests; no vanilla stock access; public teller/shop/terminal UI still works; maintenance restricted |
| Currency | 1→10 and 10→1 exactly; remainder, zero, large amount, cap/overflow, full inventory, changed inventory while form open; total/reserve reconciliation |
| Identity/offline | Rejoin, death/respawn, full restart and offline sale preserve owner/account; name changes tested if feasible or explicitly documented; no online selector needed |
| Shops/items | Claim race, ten-listing limit, price bounds, stack quantity, exact names/lore/enchantments/damage/books/maps/container contents; no removal of rejected items |
| Concurrency | Two buyers/one lot, buy vs delist/reprice/abandon/foreclose, two simultaneous debits, double-click/replayed form; one valid outcome and correct totals |
| Failures | Inject exception at each mutation boundary; disconnect/death, unload, save/restart, controlled process termination in disposable BDS; no blind retry of ambiguous delivery |
| Recovery | Pending intents reconcile before trade; quarantine/administrator resolution exercised; full recovery storage fails safely; no stock drops or overwritten items |
| Leaderboards | Online+offline top 5/top 3/full list, ties, zero supply, percentages, private own-rank line, listing total, broadcast throttling and 30-second floating refresh |
| Card/teller | Persistent protected teller; real custom card/icon; reissue cooldown; region restriction; no remote mutations; cloned card grants no authority |
| Milestones | Real BedrockAdvancements/Server Milestones integration awards #8 once after first successful listing; #1–7 unaffected; unavailable adapter reported rather than mocked as complete |
| Admin | Member/forged request denied; correct operator and console authorization; validated amounts/IDs; audit, maintenance and foreclosure confirmation work |
| Performance | Proposed target: economy script work p95 under 2 ms/tick and no economy-caused watchdog warnings under 20-player-equivalent bounded interaction load; report actual players versus simulated service calls, hardware and instrumentation |
| Client experience | PC and at least one controller/touch client; clear text, no raw IDs, readable glyph fallback, all forms cancel safely, no RP collisions |
| Update/restore | Upgrade keeps UUIDs/balances/stock; reject unknown schema; restore whole matching world+packs backup and reconcile; never restore ledger independently of items |

Do not claim a synthetic 20-account test proves 20 networked clients. If the pinned runtime lacks usable tick profiling, measure/report the supported observables and resolve the performance gate explicitly rather than inventing timings. No broad benchmarking of unrelated search/catalog services.


## Repository setup excerpts
### Core Mandatory Addons (The Base 7):
* **Bedrock World Border** (by *myGen*): Behavior Pack (`.mcpack` / `.zip`) and Resource Pack enforcing 2048×2048 Overworld and 1024×1024 Nether.
* **VCMC Proximity Voice Chat**: Official Bedrock server pack (`behavior_packs/vcmc_bp` and `resource_packs/vcmc_rp`) with companion app.
* **BedrockAdvancements** (by *myGen*): Base engine pack bringing Java-style advancements, toast notifications, and progress trees to Bedrock.
* **Server Milestones Pack (`Server_Milestones.mcpack`)**: Custom expansion pack adding our 7 signature server achievements.
* **Raiyon's Dynamic Light**: Real-time handheld and off-hand dynamic lighting (Script API 1.21+).
* **The Land Claim Addon** (by *NasaRemix & Areed*): Non-invasive UI-based homestead territory protection and chest locking (teleport button removed).
* **Clear Glass** (from *Bedrock Tweaks*): Clean transparent window textures removing default diagonal glare scratches (~50 KB).
* **Brewing Guide** (by *DevAV*): Direct visual potion recipe overlay in the Brewing Stand interface (~200 KB resource pack).

### Optional Modular Addons (Enable / Disable as Desired):
* **(Optional) Twixxel's Stalkers** (by *PnTMC*): Psychological night horror entity; strictly Overworld-only with 7-heart jump-scare damage (14 HP), guaranteed 1-hit vanish, and 30-minute global cooldown.
* **(Optional) GraveStones** (by *Effect99*): Anti-despawn death chest protection with coordinate tracking key (no teleportation).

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
# 32 is the hard ceiling for Bedrock multiplayer (do not attempt higher)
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


## 8. Advancements & The "Signature 7" Pack

The server runs **BedrockAdvancements** by *myGen*. This provides:
* **100+ standard Java/Bedrock advancements** pre-loaded (all standard survival progression steps).
* **The Book of Advancements:** Crafted by surrounding a normal Book with 4 Amethyst Shards. Can be browsed in inventory or placed on a Lectern.
* **On-Screen Toasts:** Visual sliding banners appear privately on the screen of the player who completed the goal.
* **Server-Wide Chat Announcements:** Just like Java Edition, achievements broadcast to public chat by default (*"Player has completed the challenge [Edge of the Known World]"*).

### The Signature 7 Custom Milestones

Our custom companion pack (**`Server_Milestones.mcpack`**) injects a dedicated **"Server Milestones"** tab alongside the vanilla trees:

| # | Milestone Name | Frame Type | Trigger Description | Coordinate Logic |
| :-: | :--- | :---: | :--- | :--- |
| **1** | **"Welcome to the SMP"** | `task` | Join the world and step into the central starter town. | Radius $\le 64\text{m}$ of $(C_X, C_Z)$ |
| **2** | **"Loud & Clear"** | `task` | Successfully link to VCMC proximity voice chat. | Event: `/vcmc:verify` completed |
| **3** | **"Night Owl"** | `task` | Sleep in a bed and help skip the night under the 25% sleep rule. | Event: Bed sleep cycle |
| **4** | **"Staking Your Claim"** | `goal` | Place and sleep in a bed at your own homestead outside town. | Distance $> 200\text{m}$ from $(C_X, C_Z)$ |
| **5** | **"Edge of the Known World"** | `challenge` | Discover and approach the Overworld 2048×2048 world border. | Distance $\ge 1{,}014\text{m}$ from $C_X$ or $C_Z$ |
| **6** | **"Bounced Back"** | `task` | Get safely repelled by the world border particle wall. | Event: `worldborder:action:teleport` |
| **7** | **"Nether Frontier"** | `challenge` | Reach the outer edge of the 1024×1024 Nether boundary. | Nether distance $\ge 504\text{m}$ from center |

*Note on Compilation:* Because milestones #1, #4, #5, and #7 require exact center coordinates, `Server_Milestones.mcpack` is compiled directly after the final seed and its certified centroid $(C_X, C_Z)$ are confirmed from the blueprint search.

---

## 9. Recommended Quality-of-Life (QOL) Addons

To keep the 20-player server engaging and eliminate common causes of burnout, the following two addons are configured:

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
* **Convenience:** Displays how to brew every potion (Invisibility, Strength, Weakness, Water Breathing, Speed, etc.) and ingredient modifiers (Redstone for duration, Glowstone for potency, Gunpowder for splash) without needing to alt-tab or look up external wikis.
* **Lightweight:** Pure UI resource pack (~200 KB), zero CPU overhead, works seamlessly on mobile, PC, and consoles.

### 5. (Optional) GraveStones (by Effect99) — Survival Death Protection
* **What it Does:** When a player dies, a locked gravestone spawns at their exact death coordinates holding all their items safely.
* **No Teleportation:** Players receive a **Grave Key** displaying coordinates and distance in meters. Players **cannot** teleport; they must make the corpse run back on foot to retrieve their items.
* **Lava & Void Proof:** Prevents gear from burning in lava or falling into the End void ($Y=1$ safety platform).
* **Anti-Theft:** Only the player holding the unique key can unlock the grave.
* **Engine Rule Requirement:** Requires `/gamerule keepInventory true`. The engine rule is used purely behind the scenes to transfer items into the grave without spilling on the ground; **players still respawn naked with an empty inventory**.
* **Modular / Optional:** If you prefer pure vanilla death penalties (where items drop on the ground and can despawn after 5 minutes), simply leave this addon uninstalled and keep `keepInventory false`.

### 6. (Optional) Twixxel's Stalkers (by PnTMC) — Psychological Night Horror
* **What it Does:** Introduces a rare, eerie watcher entity that silently observes players at night from afar (behind trees, ridge lines, or through glass base windows) and disappears when stared at or approached.
* **Multiplayer Dynamics & Concurrency:**
  * **One at a Time:** The addon script uses an internal global cooldown timer and targets **only one player at a time**. It will **not** spam 20 stalkers across your server.
  * **Visible to Everyone:** The Stalker is a true server-side network entity (`pntmc:stalker`). Any other player looking in the same direction can see it standing behind their friend, creating hilarious and terrifying organic reactions on **VCMC proximity voice chat**.
  * **Target Switching:** While spawned, it focuses on its chosen target. However, if a second player attacks it or gets significantly closer than the original target, the entity's target selector re-evaluates and switches focus to the closer player. If the original target logs off, dies, or sleeps, the entity despawns or redirects. On every fresh spawn cycle, the script randomly selects a new target from all active Overworld players.
* **Spawn Timing & Conditions (When Does it Spawn?):**
  * **Night Time & Low Light:** Spawns during the Minecraft night cycle (time $> 13000$ ticks) or inside deep unlit caves (block light level $\le 7$).
  * **Perimeter Distance:** Spawns at a perimeter of **24–48 blocks away** from the target player, specifically seeking spots with partial line of sight (behind tree trunks, over hill ridges, or right outside window glass).
  * **Overworld Only Enforcement:** Strictly restricted to `minecraft:overworld` via `behavior_packs/stalker_bp/spawn_rules/stalker.json` (or script check `player.dimension.id === "minecraft:overworld"`). It will never spawn in the Nether or End.
* **Despawn Triggers (How to Make It Despawn):**
  * **Player Eye Contact (Stare-Down):** Center your crosshair directly on its body/face and stare at it for $\approx 1.5–2$ seconds. The script registers the eye-contact vector, emits a loud screech, bursts into dark smoke particles, and instantly despawns (`entity.remove()`).
  * **Charging It (Sprinting Closer):** If you sprint directly toward it, crossing within **$\approx 12$ blocks** triggers its proximity flee response, causing it to vanish before you can touch it.
  * **Illumination & Sleeping:** Placing torches/lanterns nearby raises block light above 7, blocking attack pathing. Sleeping in a bed (under the 25% sleep rule) triggers daybreak, which immediately despawns it silently.
  * **Slaying It:** Shooting it from range with a bow/crossbow or hitting it mid-charge kills it (20–40 HP), granting XP and permanently despawning it for that cycle.
  * **Admin Emergency Command:** If an active stalker ever bugs out or an admin needs to banish it instantly, execute this in server console or chat:
    ```mcfunction
    /kill @e[type=pntmc:stalker]
    ```
* **AI Behavior & Attack Conditions (When Does It Charge?):**
  * **Case 1: Stare-Down (Repelled):** Player looks directly at it $\rightarrow$ Stalker screeches, turns to smoke, and vanishes. (Player successfully defends themselves).
  * **Case 2: Seen, Then Back Turned (The Ambush):** If a player catches a glimpse of it (crosshair passes over it) but then turns their back, ignores it, or runs away into the dark $\rightarrow$ The Stalker enters aggressive ambush mode, initiates a **silent high-speed sprint charge**, and hits for **7 hearts (14 HP)** with a jumpscare sting + temporary Darkness before instantly vanishing.
  * **Case 3: What If the Player Never Sees It? (Oblivious Target):** If the player is busy crafting, organizing chests, mining, or facing away and never registers line of sight during the 60–90 second observation window, **it will NOT charge**. Charging an unaware player feels cheap. Instead, it plays a faint eerie whisper/wind sound, **silently dissolves into the shadows, and immediately retargets another active Overworld player** (or resets into its cooldown). The entity never remains stuck outside an empty wall or an AFK player.
* **Can the Stalker Enter Houses? (Base Safety):**
  * **No Wall Phasing or Block Breaking:** The Stalker possesses standard solid collision boxes. It **cannot** phase through walls, break blocks, or glitch through glass.
  * **Closed Doors Protect You:** It cannot open closed wooden doors, iron doors, trapdoors, or fence gates. Closing your doors keeps you 100% physically safe.
  * **Interior Light Repulsion:** It will not enter well-lit rooms (light level $\ge 8$). Standard home lighting (torches, lanterns) keeps indoor spaces safe.
  * **Open Doors in Darkness:** If a player leaves their front door wide open and the room is pitch black, it can pathfind inside. Keep your front doors shut!
  * **Window Watching Synergy (Clear Glass):** Its intended design is lurking in the dark garden outside and staring *through* windows. With our **Clear Glass** pack active, players looking out their windows will get a crystal-clear, terrifying view of the Stalker staring right at them through the glass!
* **Combat Mechanics (Attacking & Defending):**
  * **How We Attack It:** 
    * *Ranged Sniping:* Players can shoot it with a Bow or Crossbow from 30+ blocks away before it triggers its flee mechanic.
    * *Cornering / Charge Counter:* If caught in a narrow cave tunnel or during its sprint charge, players can strike it with a sword or axe.
* **Damage Calibration: 7 Hearts (14 HP) + Guaranteed 1-Hit Vanish:**
  * In Minecraft Bedrock, 1 heart = 2 HP. To configure exactly **7 hearts** of base damage, edit `behavior_packs/stalker_bp/entities/stalker.json`:
    ```json
    "minecraft:attack": {
      "damage": 14
    }
    ```
  * **Guaranteed 1-Hit Vanish Guard (Impossible to Hit Twice):**
    To ensure players never get double-tapped in cave corners or desync traps, enforce instant deletion on hit in `behavior_packs/stalker_bp/scripts/main.js`:
    ```javascript
    // 1-Hit Guaranteed Vanish: Deletes stalker immediately on first contact
    world.afterEvents.entityHitEntity.subscribe((event) => {
        if (event.damagingEntity?.typeId === "pntmc:stalker") {
            // Spawn jump-scare smoke particles at impact location
            event.hitEntity.dimension.spawnParticle("minecraft:huge_explosion_emitter", event.damagingEntity.location);
            // Instantly delete the entity so a second strike is impossible
            event.damagingEntity.remove();
        }
    });
    ```
  * **Armor Damage Breakdown (Survival Impact):**
    * *Unarmored Player (Naked):* Takes 7 hearts, dropping to **3 hearts (6 HP)**. Pure adrenaline spike and panic, but 100% guaranteed survival for a full-health player!
    * *Full Iron Armor (60% reduction):* Takes $14 \times 0.40 = 5.6\text{ HP}$ ($\approx 2.8$ hearts), leaving them with **7.2 hearts**.
    * *Full Diamond Armor (80% reduction):* Takes $14 \times 0.20 = 2.8\text{ HP}$ ($\approx 1.4$ hearts), leaving them with **8.6 hearts**.
* **Enforced 30-Minute Global Cooldown (`36000` Ticks):**
  * The server enforces a strict **30-minute global cooldown** between stalker appearances.
  * In `behavior_packs/stalker_bp/scripts/main.js` (or `config.js`):
    ```javascript
    // Enforced 30-minute server cooldown (30 min * 60 sec * 20 ticks = 36000 ticks)
    const STALKER_COOLDOWN_TICKS = 36000;
    ```
  * *Why 30 minutes is optimal:* It strikes at most 1–2 times per real-time hour across the entire 20-player community. It guarantees that every encounter remains rare, shocking, and atmospheric, rather than becoming annoying spam.
* **Server Tick Rules:**
  * **Server Random Tick Speed (`/gamerule randomtickspeed`):** Keep strictly at **`1`** (Bedrock factory default). Do NOT raise this to 3 on a 20-player server.
  * **Server Simulation Distance (`tick-distance`):** Keep strictly at **`4`** in `server.properties`.
* **Modular / Optional:** Completely toggleable. Simply drop `stalker_bp/` and `stalker_rp/` into the server or leave them out according to community preference.

---

