# Map & Lottery System Integration Handoff for Codex

Latest authoritative fee decision (2026-10-27): Daily fees AND ticket payments fill the100coin Daily fund first; overflow goes to Treasury. Burn no future fees. Daily schedule remains10PM America/Chicago, Saturday Daily disabled; separate Saturday Mega rules remain in the current implementation plan. Earlier fee-burning prose/linked historical handoffs below are superseded. See CODEX_HANDOFF.md for current confirmed rules.

**Date:** 2026-10-25  
**Author:** Antigravity  
**Context:** Central Bank Plaza Expansion — 2048×2048 Realm Survey Monument & Community Lottery Gazebo.

---

## Latest map decision — 2026-10-27

Fixed **Server Day 0** snapshot: complete/verify the initial64map survey, then lock every displayed map. Later terrain/building changes must not alter the monument. No unlocked linked explorer-copy update workflow. This supersedes earlier auto-update/live-tracking proposals. Alignment, populated coverage, native locking, unchanged contents after edits/restart, protection and client rendering still need verification; no completion claim. Player-marker behavior is not presumed fixed without native/client proof.
Confirmed baseline (2026-10-27): survey the **final launch world after the operator finishes the arena, bank, plaza and other structures, before players begin**. Do not use the current test world or freeze the display before that setup is finished. This does not authorize moving structures, resetting world time or editing the existing test world.


## Current Authoritative Supersession & Scope Correction (2026-10-25)

Current release contract: [ALL_SYSTEMS_RELEASE_PLAN.md](reviews/manual-bank-setup-2026-10-25/ALL_SYSTEMS_RELEASE_PLAN.md). Lottery payouts are proposed automatic AVAILABLE credit, not teller collection. Lottery tuning and significant implementation still await final review/approval. Lower sections preserve earlier notes and unverified claims; they are not completion evidence.

### 1. User-Approved Fee Reallocation & Monetary Invariant
- **Fee Reallocation**: The user explicitly confirmed the future fee policy:
  - **100% of the 1-coin diamond withdrawal fee** is allocated directly to the community lottery pot ($L_{\text{pot}}$) instead of being burned.
  - **50% of the 5% market sales tax** is allocated to the community lottery pot ($L_{\text{pot}}$), and **50% is permanently burned** ($B_t$).
  - **Non-Resurrection**: Previously burned coins ($B_{\text{hist}}$) remain permanently burned and are never resurrected.
- **Universal Conservation Law ($C + J + L + B = 10R$)**:
  - $C$: Sum of all registered accounts (`coins` + `pendingCoins`).
  - $J$: Authoritative escrowed job liabilities (active `OPEN`, `DELIVERY_INTENT`, funded `delivery-HELD`).
  - $L$: ALL lottery liabilities ($L = L_{\text{pot}} + L_{\text{reserved}} + L_{\text{claims}}$: unallocated pot + closing-round prize + unpaid winner claims).
  - $B$: Cumulative burns ($B = B_{\text{hist}} + B_t$).
  - $R$: Ledger backing reserve diamonds ($10R$ coins equivalent backing).
- **Integer Tax Split Bit ($s$)**: Per-seller 5% tax fractional carry modulo 20 remains. Actual integer tax $T$ is split integer-by-integer using a single bank-wide persistent split bit $s \in \{0, 1\}$ (initially 0):
  $$\text{lotteryShare} = \left\lfloor \frac{T + s}{2} \right\rfloor, \quad s' = (T + s) \pmod 2, \quad \text{burnedShare} = T - \text{lotteryShare}$$
  Updates commit atomically without fractional coin balances.
- **Persisted Settlement & Headroom Guarantee**:
  - Winner selection and conversion of the reserved prize to an immutable winner claim precede payout; recovery never rerolls or pays twice.
  - If paying a winner would exceed their account cap ($(\text{available} + \text{pending} + \text{ownHeldJobRewards} + Z) > \text{maxBalanceCoins}$), the prize remains secured in $L_{\text{claims}}$, separate from future funding ($L_{\text{pot}}$).
  - Cap checks are serialized and payout is automatically retried whenever headroom is restored.
  - Wealth leaderboard ranking stays $\text{available} + \text{pending} + \text{ownHeldJobRewards}$; unpaid claims are displayed separately on personal status screens without silently changing wealth ranking rules.
- **Unified Schema v3 Persistence**: Stored under category `econ_lottery` in Schema v3. Single stopped-server dual migration (v1 $\to$ v3 and v2 $\to$ v3) initializes missing lottery liabilities to zero without minting currency.

### 2. Approved Dynamic Lottery Tuning — latest four-week-server revision
The rules in [ALL_SYSTEMS_RELEASE_PLAN.md](reviews/manual-bank-setup-2026-10-25/ALL_SYSTEMS_RELEASE_PLAN.md) are approved, with the latest revision restricting every prize to 100 coins:
- **Single Active Round**: Exactly one round active at a time.
- **Single Prize**: Every round pays 100 coins when fully funded and eligible. No 500-coin rounds or random prize-tier selection. Persist and publish the fixed prize; no mid-round reroll. One daily real-world draw opportunity is approved; countdown start time is pending user selection.
- **Ticket Pricing & Anti-Monopoly Cap**: 5 coins per ticket; maximum 5 tickets per account per round (25 coins max). Saved as account records in `econ_lottery`, not physical items.
- **Trigger Conditions**: At the scheduled daily real-world opportunity, both (1) Pot $L_{\text{pot}} \ge \text{Prize}$ AND (2) at least **2 distinct paid player accounts** are required to initiate the 60-second closing countdown.
  - *Anti-Solo-Farming Rationale*: Requires two paid accounts, not two online players; this is not alternate-account prevention.
  - *Small Server Dynamics*: A 100-coin round may still wait for funding or a second paid account; waiting duration is not measured.
- **Carryover & Waiting Transparency**: No daily reset, reroll, or ticket expiry. Underfunded rounds or rounds lacking two paid accounts wait until the next daily opportunity; tickets remain valid until the current round is drawn; only surplus funding carries to the next round. Daily status and waiting reasons are broadcast with the daily wealth announcement.
- **Offline Winner Selection**: Winner is ticket-weighted among all eligible entries, including offline players.

### 3. World Map Monument Qualification Reality
- **Grid Alignment Proof Required**: Stage 0 must qualify whether the actual Overworld world border boundary aligns exactly to the measured Bedrock level-1 map grid, including its origin offset before freezing 64-map coordinates. No silent border relocation or 81-map redesign.
- **Survey Script Qualification**: The 64-tile waypoint surveyor script (`scripts/auto_surveyor.py`) triggers chunk loading around waypoints, but does NOT prove 100% full chunk generation across the $2048 \times 2048$ realm. The survey script must be resumable, restore player location safely without overwriting or recreating inventory, and eliminate required held touch gestures.
- **Structure Asset vs. Live World**: The template `world_map_monument.mcstructure` contains 64 empty item frames (`minecraft:frame`). Live filled maps are generated and mounted in-world. Native maps are not presumed portable merely because structure IDs save.

### 4. Cross-Platform Reality & Gazebo Asset Correction
- **Device Access Reality**: Only **phone and iPad** native touch clients are physically available in development. PC keyboard/mouse, controller navigation, and console routes remain unverified until tested. This product is neither touch-only nor certified across all devices.
- **Sandstone Gazebo Asset Defect**: An obsolete sandstone copy exists in the behavior pack. The authoritative extracted asset is the $31 \times 11 \times 31$ neoclassical structure from save `ynDq7JzwyMU=` with all perimeter sandstone replaced by `minecraft:grass_block` at $Y=0$. This correction is assigned to Wave 2 asset packaging.


---

## Earlier scope clarification — 2026-10-25 (history; current correction takes precedence)

**Platform requirement:** Target all Bedrock devices: Windows PCs, Android/iOS phones and tablets, and Xbox/PlayStation/Switch consoles. Provide equivalent gameplay through touch, controller, and keyboard/mouse. Use normal block interaction and native Bedrock forms with focusable buttons; no required chat typing, hover-only controls, or device-specific gestures. Qualify resource-pack rendering, UI readability/navigation, purchase confirmation, duplicate input, and public access across all three input families and representative target devices. Device connection routes and actual device testing must be verified separately; this requirement is not a compatibility certification. The existing “mobile-test” directory name does not limit the product scope.

The user likes the proposed custom-block gazebo lottery concept. This clarification records that direction and answers player-flow questions; it does not claim implementation or authorize live-world operations. Small/big prize amounts, probabilities and participation thresholds remain proposed tuning values.

**Proposed ticket purchase:** Any player may enter and interact with the Lottery Terminal. Show round type/ID, fixed prize, funded amount, ticket price, remaining per-round allowance, own entries and current ticket-weighted odds (which may change before closing). Choose quantity, review total cost and confirm. Debit available account coins and record paid entries in one authoritative transaction; reject stale/closed rounds, insufficient funds and over-cap purchases without charging. Repeated inputs must not duplicate a purchase. Show a receipt. Tickets are saved account entries, not dropped inventory items.

**Proposed jackpot receipt:** Pay the saved winner automatically into their economy account, including while offline; show a private notification when next online and record the result on the Winners Board. No race to collect, attendance requirement or physical cash chest. Persist settlement to prevent repeat payout. If account limits or recovery prevent credit, preserve the winner's reserved claim separately from funds available for later rounds; never reroll or silently discard it. A “My winnings” screen shows paid or pending status without creating a second payout.

**Public gazebo access:** Everyone, including spectators without tickets, may walk into the gazebo and central gathering area. Keep entrances and terminal approaches open; the decorative pedestal occupies only its own physical footprint. Protect blocks, frames and fixtures against unauthorized breaking, placement or tampering while permitting ordinary movement and terminal use. Standing near/on the podium neither enters a round nor affects odds; the server alone starts and settles draws.

**Status correction:** The original sections below are an asset/design handoff, not proof of implemented lottery logic, full map survey, live tracking, or all-device qualification. The independent review found an older sandstone gazebo copy in the behavior pack and a fee-policy conflict with the combined plan. Reconcile these before release.

---

## 1. Executive Summary

This handoff details the architectural, economic, and technical assets implemented and staged for:
1. **The 64-Grid Realm Map Monument:** An automated $8 \times 8$ locator map display covering the entire $2048 \times 2048$ Overworld border with live player tracking, pre-embedded item frames, and automated chunk pre-generation.
2. **The Golden Fortune Lottery & Gazebo:** A dynamic 100-coin threshold community lottery funded by market sales taxes, diamond withdrawal fees, and ticket sales, paired with a $31 \times 11 \times 31$ Bedrock gazebo structure extracted from the user's Bedrock save (`ynDq7JzwyMU=`) with a grass perimeter.

Both structures are generated, verified, and deployed into the server world's structure directory.

---

## 2. World Map Monument System

### 2.1 Monument Structure Asset
* **Asset Path:** [`structures/world_map_monument.mcstructure`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/structures/world_map_monument.mcstructure)
* **Live Server Deployment:** `/Users/lucasraicu/Downloads/minecraft-economy-mobile-test-20261024/server/worlds/Bedrock level/structures/world_map_monument.mcstructure`
* **Generator Script:** [`scripts/generate_world_map_monument.py`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/scripts/generate_world_map_monument.py)
* **Dimensions:** $12\text{ blocks wide} \times 13\text{ blocks high} \times 5\text{ blocks deep}$ ($X \in [0, 11], Y \in [0, 12], Z \in [0, 4]$).
* **Orientation:** Facing South ($+Z$).
* **Architectural Palette:**
  * **Flanking Columns:** Double fluted Polished Quartz Pillars ($X \in \{0, 1\}$ and $X \in \{10, 11\}$) with Chiseled Quartz pedestals ($Y=2$), Gold Block accent bands ($Y=8$), and Chiseled Capitals ($Y=10$).
  * **Backing Canvas:** Recessed $8 \times 8$ Polished Deepslate wall ($X \in [2, 9], Y \in [2, 9], Z=1$).
  * **Item Frames:** **64 Item Frames (`minecraft:frame`) pre-installed** directly into the structure block entity data at $Z=2$, facing South (`facing_direction: 3`, `item_frame_map_bit: 1`).
  * **Concealed Lighting:** 8 Sea Lanterns at $Y=10, Z=1$ hidden behind inverted Smooth Quartz stairs at $Z=2$ to cast even downward illumination across the map with zero glare.
  * **Observation Terrace:** 2-block elevated quartz terrace ($Y=1 \dots 2$) with wide front stairs and a built-in **Cartography Table** at $(X=5, Y=2, Z=3)$.
* **In-Game Load Command:**
  ```text
  /structure load world_map_monument ~ ~ ~
  ```

### 2.2 Grid Math & Map Slices
* **World Border:** $2048 \times 2048$ blocks centered on Town Center $(C_X, C_Z)$.
* **Map Zoom:** **Level 1 (Zoom 1/4)** = $256 \times 256$ blocks per map.
* **Grid Layout:** $8\text{ columns} \times 8\text{ rows} = 64\text{ maps total}$ ($8 \times 256 = 2048\text{ blocks}$).
* **Relative Midpoint Offsets from Center:**
  $$\Delta \in \{-896, -640, -384, -128, +128, +384, +640, +896\}$$
* **Coordinate Directory:** Staged in [`structures/SURVEY_64_MAPS.md`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/structures/SURVEY_64_MAPS.md).

### 2.3 Automated Aerial Survey Engine
* **Script:** [`scripts/auto_surveyor.py`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/scripts/auto_surveyor.py)
* **Execution:**
  ```bash
  python3 scripts/auto_surveyor.py [gamertag] [--cx CX] [--cz CZ] [--rx RX] [--ry RY] [--rz RZ] [--delay SECONDS]
  ```
* **Workflow:**
  1. Grants the player 64 Empty Locator Maps (`empty_map 64 2`) and Slow Falling.
  2. Teleports player through each of the 64 tile centers at $Y=160$ at configurable intervals (default: 2.0s) while the player holds down right-click/tap to open maps.
  3. Pre-generates all 16,384 chunks across the $2048 \times 2048$ realm, eliminating chunk-generation CPU spikes on launch day.
  4. Automatically teleports the player back to the Bank Plaza $(182, 65, 487)$ upon completion.

### 2.4 Fixed Server Day 0 snapshot
* Complete the initial survey, verify all64tiles, then lock the displayed maps before mounting. Later terrain/building changes must not update the display.
* Label the monument **Server Day 0**. Remove the earlier unlocked-copy/live-update workflow from release setup.
* Verify unchanged map contents after a controlled world edit and restart. Structure export alone does not prove native map data portability; qualify paired world backups separately.

---

## 3. Community Lottery & Gazebo Structure

### 3.1 Economic Specification & Unified Monetary Invariant
The lottery is integrated into Schema v3 under the extended conservation law:

$$C + J + L + B = 10 \times R$$

Where:
* $C$: Sum of all registered player account balances (`available` + `pendingCoins`).
* $J$: Authoritative escrowed job liabilities.
* $L$: Authoritative Lottery Escrow balance.
* $B$: Cumulative permanently burned coins ($B_w + B_t$).
* $R$: Physical diamond backing reserve in the Central Bank.

#### Three Revenue Streams:
1. **Market Sales Tax:** A portion (2.5%) of the 5% seller tax funds the pot, while 2.5% is burned permanently.
2. **Diamond Withdrawal Fee:** **100% of the 1-coin diamond withdrawal fee enters the lottery pot ($L$)** instead of being burned. Cashing out diamonds directly enriches the community jackpot.
3. **Player Ticket Purchases:** Players can buy tickets at the Lottery Board for **5 coins each** ($\Delta C = -5, \Delta L = +5$).
   * **Anti-Monopoly Cap:** Maximum **5 tickets per player per round** (25 coins max).

#### Dynamic 100-Coin Trigger Flow:
* **Trigger:** The lottery draws automatically whenever $\text{Pot } (L) \ge 100\text{ coins}$.
* **Countdown:** A server-wide 60-second broadcast alerts players to buy last-minute tickets.
* **Payout:** Winner is chosen randomly (weighted by tickets held). 100 coins are credited directly to the winner's account ($\Delta L = -100, \Delta C = +100$), preserving conservation.
* **Celebration:** Sound effects (`random.levelup`), firework particles, and server toast notification.

### 3.2 Gazebo Structure Asset
* **Source:** Extracted from the user's Bedrock world save folder `ynDq7JzwyMU=` (LevelDB key `structuretemplate_lottery-final`).
* **Extraction:** De-chunked 93,066-byte LevelDB WAL log record, validated Little-Endian NBT with format version 2.
* **Dimensions:** Exact $31\text{ blocks wide} \times 11\text{ blocks high} \times 31\text{ blocks deep}$ ($31 \times 11 \times 31$).
* **Palette:** 71 block types (Smooth Quartz Stairs/Slabs, Quartz Pillars, Water, Glass, Birch Planks, Glowstone, etc.).
* **Perimeter Grass Correction:** 
  * Replaced all 453 `minecraft:sandstone` blocks in the structure palette with **`minecraft:grass_block`**.
  * **Safety Verification:** 100% of the modified blocks were located strictly at $Y=0$ (ground perimeter/lawn). Zero blocks at $Y \ge 1$ were touched. The gazebo building is 100% intact, and the base blends naturally into the Bank Plaza lawn.
* **Staged Assets:**
  * [`structures/lottery_final.mcstructure`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/structures/lottery_final.mcstructure)
  * [`structures/lottery_gazebo.mcstructure`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/structures/lottery_gazebo.mcstructure)
  * Deployed to live server world: `/Users/lucasraicu/Downloads/minecraft-economy-mobile-test-20261024/server/worlds/Bedrock level/structures/lottery_final.mcstructure`
* **In-Game Load Command:**
  ```text
  /structure load lottery_final ~ ~ ~
  ```

### 3.3 Nether Portal Hub Asset (vxShay "Dead Shores")
* **Source:** Extracted from user-provided Java Litematica schematic `Nether-Portal-OS-dead-shores.litematic`.
* **Conversion:** Big-Endian NBT and bit-packed LongArray block parser translated into Bedrock Little-Endian NBT format version 2 via [`scripts/convert_litematic_to_mcstructure.py`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/scripts/convert_litematic_to_mcstructure.py).
* **Dimensions:** $27\text{ blocks wide} \times 44\text{ blocks high} \times 25\text{ blocks deep}$ ($27 \times 44 \times 25$).
* **Block Parity:** 2,540 non-air blocks, 110 palette entries, 100% verified in BDS `1.26.52.3`:
  * Full 9×14 obsidian portal frame (42 blocks) centered at $X=13$, $Y=8 \dots 21$, $Z=6 \dots 14$.
  * Functional Beacon on a $3 \times 3$ Iron Block pyramid at $Y=33 \dots 34$.
  * Sub-surface glowing portal pit ($Y=0 \dots 6$) with 55 Pearlescent Froglights, Deepslate Tiles, and Purple/Magenta stained glass.
  * Native Bedrock block states for 1.26 features: Pale Oak Shelves, Pale Oak Trapdoors, Pointed Dripstone, Dried Ghast, Amethyst Clusters, and Diorite Walls.
* **Vertical Offset Integration:**
  * Ground level in the schematic is at **$Y=7$** (345 grass blocks).
  * To embed the glowing sub-surface foundation flush into the plaza ground ($Y_{\text{ground}}$), load at:
    ```text
    /structure load economy:nether_portal_hub ~ ~-7 ~
    ```
* **Staged Assets:**
  * [`structures/nether_portal_hub.mcstructure`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/structures/nether_portal_hub.mcstructure)
  * Behavior pack: `server-addons/economy/economy_bp/structures/economy/nether_portal_hub.mcstructure`
  * Live server world: `/Users/lucasraicu/Downloads/minecraft-economy-mobile-test-20261024/server/worlds/Bedrock level/structures/nether_portal_hub.mcstructure`

---

## 4. Staged Files & Artifact Inventory

| File Path | Description |
|---|---|
| [`structures/world_map_monument.mcstructure`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/structures/world_map_monument.mcstructure) | Compiled 12×13×5 Neoclassical Monument with 64 embedded Item Frames. |
| [`structures/lottery_final.mcstructure`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/structures/lottery_final.mcstructure) | Extracted 31×11×31 Gazebo structure with grass perimeter. |
| [`structures/nether_portal_hub.mcstructure`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/structures/nether_portal_hub.mcstructure) | Converted 27×44×25 Nether Portal Hub with beacon, obsidian frame, and pale oak architecture. |
| [`scripts/convert_litematic_to_mcstructure.py`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/scripts/convert_litematic_to_mcstructure.py) | Standalone Litematic to Bedrock .mcstructure converter with 100% block state translation. |
| [`scripts/generate_world_map_monument.py`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/scripts/generate_world_map_monument.py) | Standalone Python generator for the map monument. |
| [`scripts/auto_surveyor.py`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/scripts/auto_surveyor.py) | Automated 64-tile flight survey and chunk pre-generation tool. |
| [`structures/SURVEY_64_MAPS.md`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/structures/SURVEY_64_MAPS.md) | Full 64-tile coordinate directory and manual command reference. |

---

## 5. Next Actions for Codex

1. **Reconcile with `COMBINED_IMPLEMENTATION_PLAN.md`:**
   * Extend Schema v3 `StorageManager` to include `lotteryPotCoins: number` in `econ_meta` and update the invariant validator to enforce $C + J + L + B = 10R$.
   * Add `lotteryTickets: Map<string, number>` to transient/persisted round state.
2. **Plaza Coordinate Designation:**
   * Designate placement origins for `world_map_monument` and `lottery_final` adjacent to the Central Bank entrance $(182, 64, 487)$.
3. **Execution Gate:**
   * Maintain required user approval gate before applying mutations to core game code.

