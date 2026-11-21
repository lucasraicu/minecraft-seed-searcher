# Colosseum Arena, Bounty Board & Slayer Leaderboard: Master Implementation Plan

> **Document Status:** Final Master Specification (Approved by User)  
> **Target Environment:** Minecraft Bedrock Dedicated Server (BDS 1.21+ / Script API 1.26.x)  
> **Integrations:** Central Bank & Player Economy (`schemaVersion: 3`), GraveStones (`Grave_B` v2.0.8), BedrockAdvancements (`BedrockAdvancements`), and 64-Grid Realm Monument.

---

## 1. Executive Summary

This plan consolidates all combat and justice features into the centralized **Gladiator Plaza**:
1. **The Colosseum Arena (`structures/arena_colosseum.mcstructure`)**: An automated 1v1 and **2v2 team skirmish** gladiator arena deployed from the $43 \times 27 \times 43$ converted structure. Features a **Zero-Loss Knockout Intercept** (lethal damage intercepted at 1 HP, 0 gear loss, no gravestone spawned) paired with a **6-second Pit "GG & Handshake" sequence** before a smooth return to the plaza.
2. **The Colosseum Bounty Board (`structures/bounty_board_monument.mcstructure`)**: An $11 \times 9 \times 5$ neoclassical notice obelisk positioned in the **Colosseum Forecourt / Gladiator Plaza**. Houses active wanted targets' heads, an interactive terminal lectern, and the **Apex Slayer Pedestal**.
3. **The Realm Slayer Leaderboard**: Strictly counts **Sanctioned Kills Only** (bounty contract hits + colosseum knockouts; zero wilderness kill-farming). The #1 Slayer receives the **`👑` Golden Spark Crown**; the #1 Richest receives the **`$` Emerald Sparkles**.
4. **Enhanced Combat Additions**:
   * **Bounty Hunter Compass:** 2-coin license fee; 30s directional tracking; 150-block proximity heartbeat chill.
   * **Rampage Bounty:** Automatic 25-coin civic bounty from the Lottery Pot placed on any player reaching a 5-kill streak.
   * **Anti-Combat-Log Punishment:** Rage-quitting while combat-tagged instantly awards the kill/bounty and spawns their GraveStone.
   * **Preset Wager Tiers:** 5, 10, and 25 coins per player (1v1 and 2v2).

```mermaid
flowchart TD
    subgraph Economy ["Central Bank Core (Schema v3)"]
        CB["Bank Escrow Ledger"]
        LP["Community Lottery Pot"]
        BURN["Permanent Currency Burn"]
    end

    subgraph Plaza ["Gladiator Plaza (Colosseum Forecourt)"]
        BM["Bounty Board Monument (11x9x5)"] -->|Interactive Terminal| UI["Combat Terminal UI"]
        UI -->|Tab 1: Bounties| BB["Active Bounties & Compass Tracker"]
        UI -->|Tab 2: Slayers| LB["Top Slayer Leaderboard & Crown Status"]
        UI -->|Tab 3: Arena| QUEUE["1v1 & 2v2 Colosseum Queue & Wagers"]
    end

    subgraph Colosseum ["Colosseum Arena (43x27x43)"]
        QUEUE -->|Red & Blue Staging Gates| FIGHT["1v1 Duel or 2v2 Skirmish"]
        FIGHT -->|Lethal Blow Intercept| KO["Zero-Loss Knockout (0 Gear Loss, No Grave)"]
        KO -->|6s Proximity Voice Banter| GG["Pit 'GG' Handshake Sequence"]
        GG -->|Action Bar Countdown| PLAZA_RETURN["Smooth Return to Gladiator Plaza"]
        KO -->|Auto-Settle Points & Wager| CB
        KO -->|Auto-Increment Kill Counter| LB
    end

    subgraph Wilderness ["Wilderness Bounty Hunting"]
        TRACK["2-Coin Lodestone Compass"] -->|30s Interval Update| HUNT["Hunt Target"]
        HUNT -->|Within 150m| CHILL["Target Warning: You feel eyes watching you..."]
        CHILL -->|Combat Tag 10s| ENGAGE["PVP Battle"]
        ENGAGE -->|Verified Kill or Combat-Log| BD["Bounty Engine"]
        BD -->|Credit Hunter Escrow| CB
        BD -->|Increment Kill Count & Streak| LB
        BD -->|Award Named Trophy Head| PH["Hunter Inventory"]
        ENGAGE -->|Safe Item Retention| GS["GraveStones Key & Grave"]
    end
```

---

## 2. Structure Assets & Gladiator Plaza Layout

Both physical structures are fully generated, verified, and stored in `structures/`:

| Asset File | Dimensions | Material Palette & Role | In-Game Command |
| :--- | :---: | :--- | :--- |
| [`structures/arena_colosseum.mcstructure`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/structures/arena_colosseum.mcstructure) | **$43 \times 27 \times 43$** | Sand/gravel pit, stone brick barriers, deepslate stairs, double slabs, seating galleries, dual staging gates. | `/structure load arena_colosseum ~ ~ ~ 0_degrees none true false true` |
| [`structures/bounty_board_monument.mcstructure`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/structures/bounty_board_monument.mcstructure) | **$11 \times 9 \times 5$** | Fluted quartz pillars, dark oak notice board backing, 8 wanted item frames, central terminal lectern, hanging lanterns. | `/structure load bounty_board_monument ~ ~ ~ 0_degrees none true false true` |

### Gladiator Plaza Orientation & Flexible Coordinates
The Bounty Board Monument is positioned in the **Colosseum Forecourt**, aligned directly across from the arena's grand entrance stairs ($Z-10$ from the arena perimeter).
* All coordinates are decoupled into `config/colosseum_config.json`:
  ```json
  {
    "arena_origin": { "x": 0, "y": 64, "z": 0 },
    "bounty_board_offset": { "x": 16, "y": 0, "z": -12 },
    "pit_bounds": { "min": [10, 5, 10], "max": [32, 6, 32] },
    "red_gate": { "x": 6, "y": 5, "z": 21 },
    "blue_gate": { "x": 36, "y": 5, "z": 21 }
  }
  ```

---

## 3. Financial Calibration & Coin Amounts

All fees and payouts harmonize strictly with the server's universal diamond-backing invariant ($C + J + L + B = 10R$) and existing multiples (**1 Diamond = 10 Coins**):

| Feature / Action | Preset Amount | Destination / Accounting Flow | Purpose & Invariant Rule |
| :--- | :---: | :--- | :--- |
| **Minimum Player Bounty** | **10 Coins** *(1 Dia)* | Debited from poster $\to$ Escrow ($J_{\text{bounty}}$) | Prevents spamming trivial bounties. |
| **Maximum Player Bounty Cap** | **100 Coins** *(10 Dia)* | Debited from poster $\to$ Escrow ($J_{\text{bounty}}$) | Matches the 100-coin daily Lottery Jackpot ceiling. |
| **Bounty Posting Tax** | **10%** *(1–10 Coins)* | Debited from poster $\to$ Lottery Pot ($L_{\text{pot}}$) | Non-refundable anti-collusion tax; directly funds the Lottery. |
| **Bounty Tracker Compass** | **2 Coins** | Hunter payment $\to$ Lottery Pot ($L_{\text{pot}}$) | Investigation license fee; prevents free radar stalking. |
| **Rampage Civic Bounty** | **25 Coins** *(2.5 Dia)* | Lottery Pot ($L_{\text{pot}}$) $\to$ Escrow ($J_{\text{bounty}}$) | Auto-placed when player hits 5 kills; turns champion into public boss. |
| **Colosseum Tier 1 Wager** | **5 Coins** / player | Escrow ($J_{\text{colosseum}}$) | 1v1: 10 coin pot $\to$ 9 to winner, 1 fee. 2v2: 20 pot $\to$ 18 to winners. |
| **Colosseum Tier 2 Wager** | **10 Coins** / player | Escrow ($J_{\text{colosseum}}$) | 1v1: 20 coin pot $\to$ 18 to winner, 2 fee. 2v2: 40 pot $\to$ 36 to winners. |
| **Colosseum Tier 3 Wager** | **25 Coins** / player | Escrow ($J_{\text{colosseum}}$) | 1v1: 50 coin pot $\to$ 45 to winner, 5 fee. 2v2: 100 pot $\to$ 90 to winners. |
| **Colosseum Wager House Fee** | **10% of Pot** | Split: 50% to Lottery Pot ($L_{\text{pot}}$), 50% Burned ($B_t$) | Preserves integer split bit ($s$); funds lottery and deflates currency. |

---

## 4. Enhanced Bounty Hunting Mechanics

### 4.1 The Bounty Hunter Lodestone Compass
1. **Acquisition:** A player selects an active contract on the Bounty Board and pays the **2-coin license fee**.
2. **Tracking Frequency:** Every 30 seconds, the compass point shifts to the target player's current general chunk coordinate (not exact block coordinates, preserving hiding ability).
3. **The 150-Block Proximity Chill:**
   * When a tracking hunter enters within 150 blocks of the wanted player, the target hears a muffled heartbeat sound (`note.bass` rhythm) and receives an action bar warning:
     $$\text{§c"You feel eyes watching you... a bounty hunter is tracking your scent."}$$
   * Creates immense cat-and-mouse tension over proximity voice chat!

### 4.2 The Rampage Bounty (Auto-Targeting High Streaks)
* **At 3 Sanctioned Kills:** Server chimes *"Killing Spree"* $\to$ subtle flame particles ignite on the player's weapon.
* **At 5 Sanctioned Kills:** Server broadcast:
  $$\text{§c⚔️ RAMPAGE! §ePlayerName §7has reached a 5-kill streak! A §625-coin bounty §7has been placed on their head!}$$
* The 25 coins are transferred from $L_{\text{pot}}$ to $J_{\text{bounty}}$. The champion becomes an official public target.

### 4.3 Anti-Combat-Log Disconnect Punishment
* **10-Second Combat Tag:** Delivered when taking damage from a hunter or inside an arena bout.
* **Disconnect Detection:**
  * Script listens to `world.beforeEvents.playerLeave` and `world.afterEvents.playerLeave`.
  * If a player leaves the server while combat-tagged:
    1. A death event is immediately forced at their logout coordinate.
    2. The full bounty payout is credited to the tagging hunter.
    3. The victim's GraveStone entity spawns right at the disconnect coordinate.
    4. Server broadcast: `§cPlayerName disconnected during combat and was executed!`

---

## 5. The Realm Slayer Leaderboard & Prestige Symbols

### 5.1 Strict Sanctioned Combat Policy (Anti-Farming Rule)
> [!IMPORTANT]
> The Slayer Leaderboard strictly counts **only sanctioned competitive kills**:
> 1. **Verified Bounty Hits:** Target had an active, funded contract on the Bounty Board.
> 2. **Official Colosseum Knockouts:** Delivered in a registered 1v1 duel or 2v2 team skirmish.
>
> *Unsanctioned wilderness kills, spawn ambushes, or killing an AFK friend do NOT increment `pvpKillsTotal` or killstreaks.*

### 5.2 Clean Iconic Prestige Symbols & Particle Auras
No text clutter or rank numbers above heads:

| Status | Nameplate Above Head | Chat Appearance | Visual Particle Aura |
| :--- | :--- | :--- | :--- |
| **👑 #1 Realm Slayer** | **`👑 PlayerName`** *(in gold)* | `👑 PlayerName: Let's duel` | A subtle ring of **Golden Sparks** (`minecraft:wax_particle`) orbiting 0.3 blocks above their head like a crown. |
| **$ #1 Realm Tycoon** | **`$ PlayerName`** *(in green)* | `$ PlayerName: Restocked stalls` | A gentle shimmer of **Emerald Sparkles** (`minecraft:villager_happy`) drifting off their shoulders. |
| **👑 $ Dual God** | **`👑 $ PlayerName`** | `👑 $ PlayerName: I run this realm` | **Both** golden crown halo and emerald sparkles active simultaneously. |

* **Real-Time Dethrone Alerts:** Server chimes with a realm-wide alert whenever a new leader takes the crown or dollar sign.
* **Daily 10 PM Broadcast:** Proclaims the reigning Slayer and Tycoon alongside the Lottery Draw.

---

## 6. Colosseum Arena (1v1 & 2v2 Skirmishes)

### 6.1 Pit "GG & Handshake" Match Resolution (No Infirmary Needed)
* **Zero-Loss Knockout Intercept:** At lethal damage (health $\le$ damage), the blow is cancelled. Defeated player drops to their knees with a white barrier shield (`resistance 255`).
* **Instant Full Health:** Both fighters restored to 100% HP.
* **6-Second Voice Chat Window:** Both fighters remain on the sand for 6 seconds to exchange "ggs" in proximity voice chat while fireworks shoot overhead.
* **Smooth Plaza Return:** An action bar countdown rings (`Exiting in 5... 4... 3... 2... 1...`) $\to$ both are teleported to the Gladiator Plaza in front of the Bounty Board.

### 6.2 1v1 & 2v2 Matchmaking
* Queue via Gladiator Master NPC or Bounty Board Terminal.
* 2v2 supports pre-formed parties (invite code) or solo queue pairing.
* Friendly fire between teammates is cancelled.
* Match ends when both fighters of a team are knocked out.

### 6.3 100% Automated Settlement
All points, Glory Elo, coin wagers, bounty transfers, and crown transfers execute **instantaneously and automatically** in the background.

---

## 7. Technical Architecture & File Plan

| Component | Target File | Description |
| :--- | :--- | :--- |
| **Monuments** | [`structures/arena_colosseum.mcstructure`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/structures/arena_colosseum.mcstructure) | Converted $43 \times 27 \times 43$ Colosseum. |
| | [`structures/bounty_board_monument.mcstructure`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/structures/bounty_board_monument.mcstructure) | Generated $11 \times 9 \times 5$ Bounty Board Monument. |
| **Config** | `server-addons/economy/config/colosseum_config.json` | Decoupled plaza/arena origin, pit bounds, gate coords, and fee values. |
| **Bounty Core** | `server-addons/economy/src/gameplay/bounty_engine.ts` | Schema v3 ledger, escrow holds, 10% lottery tax, 25-coin rampage bounty. |
| **Tracker Core** | `server-addons/economy/src/gameplay/bounty_tracker.ts` | 30s Lodestone compass updates, 150m proximity heartbeat warning. |
| **Anti-Combat-Log** | `server-addons/economy/src/gameplay/combat_logger.ts` | 10s combat tag tracking, disconnect execution, gravestone spawn. |
| **Slayer Core** | `server-addons/economy/src/gameplay/slayer_leaderboard.ts` | Sanctioned kill filter, streak tracker, `👑` and `$` particle aura loop. |
| **Colosseum Core** | `server-addons/economy/src/gameplay/colosseum_engine.ts` | State machine, 1v1 & 2v2 queues, knockout intercept, pit GG sequence, wager settlement. |
| **Combat UI** | `server-addons/economy/src/gameplay/combat_forms.ts` | Unified ActionForms for Bounties, Compass acquisition, Slayer rankings, and Colosseum wagers. |
| **Tests** | `tests/bounty_engine_test.mjs` | Automated tests for escrow conservation, lottery split, and rampage trigger. |
| | `tests/bounty_tracker_test.mjs` | Automated tests for 30s compass target tracking and 150m proximity trigger. |
| | `tests/combat_logger_test.mjs` | Automated tests for 10s combat tagging and disconnect execution. |
| | `tests/slayer_leaderboard_test.mjs` | Automated tests for sanctioned-only kill filtering and prestige symbol updates. |
| | `tests/colosseum_engine_test.mjs` | Automated tests for 1v1/2v2 state transitions, friendly-fire suppression, and pit GG flow. |

---

## 8. Implementation Stages

1. **Stage 1: Asset Packaging & Coordinates** *(Completed)*
   * `arena_colosseum.mcstructure` and `bounty_board_monument.mcstructure` generated and validated.
2. **Stage 2: Knockout Intercept & Pit "GG" Return**
   * Implement `world.beforeEvents.entityHurt` intercept and 6-second pit sportsmanship sequence on disposable BDS.
3. **Stage 3: Colosseum Engine (1v1 & 2v2) & Wager Settlement**
   * Implement 1v1/2v2 queue, friendly-fire cancellation, and 5/10/25 coin wager escrow.
4. **Stage 4: Bounty Engine, Tracker Compass & Anti-Combat-Log**
   * Wire bounty contracts with 10% Lottery Pot tax and 2-coin compass tracking.
   * Implement 150m proximity heartbeat chill and combat-tag disconnect punishment.
5. **Stage 5: Slayer Leaderboard & Prestige Crown/Dollar Sparkles**
   * Implement sanctioned-only kill counter, 5-kill Rampage bounty, `👑` golden halo sparks, and `$` emerald sparkles.
6. **Stage 6: Integrated Regression & Client Qualification**
   * 100% pass across banking test suite and new combat tests; qualify on touch and keyboard/mouse.
