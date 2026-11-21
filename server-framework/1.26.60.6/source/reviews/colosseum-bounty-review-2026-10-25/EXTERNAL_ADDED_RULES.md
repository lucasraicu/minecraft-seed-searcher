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
   * **Rampage Bounty:** Outlaw Bond (25 coins staked from the outlaw's own account, or trophy-only) on any champion reaching a 5-kill streak. Zero lottery withdrawals.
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

### 3.1 The "Protected Lottery" Principle (One-Way Inflow Only)
> [!IMPORTANT]
> **Zero Lottery Withdrawals:** Combat systems (Bounties, Rampage, Colosseum) **NEVER** withdraw, pull, or drain coins from the Community Lottery Pot ($L_{\text{pot}}$). 
> * The Lottery Pot is reserved **exclusively** for the 100-coin nightly Golden Fortune Draw.
> * Combat fees flow **inward only** into the lottery pot to accelerate funding, following the approved cap rule: $\text{fund} = \min(F, \max(0, 100 - Q)), \text{burn} = F - \text{fund}$.
> * When the lottery pot is full ($Q=100$), excess combat fees are **100% permanently burned** ($B_t$).

### 3.2 Financial Matrix & Per-Target Bounty Cap

All fees and payouts harmonize strictly with the server's universal diamond-backing invariant ($C + J + L + B = 10R$) where **1 Diamond = 10 Coins**:

| Feature / Action | Preset Amount | Destination / Accounting Flow | Purpose & Invariant Rule |
| :--- | :---: | :--- | :--- |
| **Player Bounty Contracts** | **10 to 100 Coins** | Debited from Poster $\to$ Escrow ($J_{\text{bounty}}$) | 100% self-funded by poster. Zero lottery withdrawal. |
| **Per-Target Aggregate Cap** | **100 Coins Max** | Cumulative escrow per target account | **Per-Target Cap:** Multiple players can contribute to a target's bounty, but the total active pool on any single target cannot exceed 100 coins. |
| **Bounty Posting Tax** | **10%** *(1–10 Coins)* | Debited from Poster $\to$ Lottery Pot ($L_{\text{pot}}$) / Burn | Non-refundable fee tops up lottery pot; excess burned if pot is full. |
| **Bounty Tracker Compass** | **2 Coins** | Hunter payment $\to$ Lottery Pot ($L_{\text{pot}}$) / Burn | 2-coin fee tops up lottery pot; excess burned if pot is full. |
| **Colosseum Tier 1 Wager** | **5 Coins** / player | Debited from Combatants $\to$ Escrow ($J_{\text{colosseum}}$) | 100% self-funded by fighters. 1v1: 9 to winner, 1 fee. 2v2: 18 to winners. |
| **Colosseum Tier 2 Wager** | **10 Coins** / player | Debited from Combatants $\to$ Escrow ($J_{\text{colosseum}}$) | 100% self-funded by fighters. 1v1: 18 to winner, 2 fee. 2v2: 36 to winners. |
| **Colosseum Tier 3 Wager** | **25 Coins** / player | Debited from Combatants $\to$ Escrow ($J_{\text{colosseum}}$) | 100% self-funded by fighters. 1v1: 45 to winner, 5 fee. 2v2: 90 to winners. |
| **Colosseum Match House Fee** | **10% of Pot** | Tops up Lottery Pot ($L_{\text{pot}}$); excess burned | 100% inward fee flow. Never withdraws from lottery. |
| **Rampage Bounty (5 Kills)** | **Outlaw Bond / Trophy** | Outlaw's own account ($C_{\text{outlaw}} \to J$) or Trophy | **Zero Lottery Withdrawal.** Outlaw stakes their own 25 coins or cosmetic crown. |

---

## 4. Enhanced Bounty Hunting Mechanics

### 4.1 Strict Domain Separation (Arena Knockouts NEVER Claim Bounties)
> [!IMPORTANT]
> **Colosseum Arena Knockouts can NEVER fulfill or claim a Bounty Board contract.**
> * **Anti-Collusion Guarantee:** Prevents two friends from queuing into a private 1v1 Colosseum match to cash out a 100-coin bounty safely without risk or item loss.
> * **Wilderness Only:** Bounties can only be executed in the open world outside safe zones (`!insideBank && !insideColosseum`). Arena bouts count toward Colosseum stats and the Slayer Leaderboard, but never pay out bounty escrow.

### 4.2 The Bounty Hunter Lodestone Compass
1. **Acquisition:** A player selects an active contract on the Bounty Board and pays the **2-coin license fee** (which feeds the lottery pot).
2. **Tracking Frequency:** Every 30 seconds, the compass point shifts to the target player's current general chunk coordinate (not exact block coordinates, preserving hiding ability).
3. **The 150-Block Proximity Chill:**
   * When a tracking hunter enters within 150 blocks of the wanted player, the target hears a muffled heartbeat sound (`note.bass` rhythm) and receives an action bar warning:
     $$\text{§c"You feel eyes watching you... a bounty hunter is tracking your scent."}$$
   * Creates immense cat-and-mouse tension over proximity voice chat!

### 4.3 The Rampage Bounty (No Lottery Drain)
* **At 3 Sanctioned Kills:** Server chimes *"Killing Spree"* $\to$ subtle flame particles ignite on the player's weapon.
* **At 5 Sanctioned Kills:** Server broadcast:
  $$\text{§c⚔️ RAMPAGE! §ePlayerName §7has reached a 5-kill streak! A §625-coin Outlaw Bounty §7is declared!}$$
* **Zero Lottery Withdrawal:** The 25-coin bounty is funded as an **Outlaw Bond from the rampaging player's own bank account** ($\Delta C_{\text{outlaw}} = -25, \Delta J_{\text{bounty}} = +25$).
  * If the outlaw survives until 9:30 PM without being slain, the 25 coins are returned to their account.
  * If slain, the hunter wins the outlaw's 25 coins + the **Rampage Trophy Head**!
  * If the outlaw has $< 25$ coins, whatever balance they have is escrowed as the bond (or trophy-only if 0). The Lottery Pot is never touched.

### 4.4 Disconnect Policy: Colosseum vs. Wilderness

| Environment | Disconnect Outcome | Inventory / Gear | Financial / Bounty Settlement |
| :--- | :--- | :--- | :--- |
| **Colosseum Arena** | **Instant Match Forfeit** *(Zero Gear Loss)* | **100% Kept.** No death occurs; no GraveStone spawns. Player spawns at full health in the plaza on next login. | Match is awarded to the opponent. The forfeiting player's match wager (if any) is surrendered to the victor. |
| **Wilderness Combat** *(Combat-Tagged by Hunter)* | **Anti-Combat-Log Execution** *(Rage-Quit Penalty)* | **Protected in GraveStone.** A death event is forced at their logout coordinate. Gear enters their GraveStone (safe from despawn/void, but requires retrieval). | Tagging hunter is credited with the verified bounty kill: receives the escrowed coins + trophy head. |

### 4.5 Contract Expiry & The 9:30 PM "Evening Cutoff"
* **Daily 9:30 PM Expiry (America/Chicago Civil Time):**
  * All active wilderness bounty contracts expire daily at **9:30 PM Chicago time**.
  * **Same-Day vs. Next-Day Roll:**
    * If posted before **8:30 PM**, the contract expires at **9:30 PM that same evening**.
    * If posted after **8:30 PM** (within the 1-hour evening cutoff), the deadline rolls over to **9:30 PM the following calendar date**, ensuring every contract has meaningful hunting time.
  * **Automated Expiry Settlement (9:30 PM):**
    * Any unfulfilled contract principal ($P$) is **automatically refunded** to the poster's Central Bank balance.
    * The **10% posting tax is non-refundable** and remains in the **Community Lottery Pot** ($L_{\text{pot}}$).
    * *The 10 PM Synergy:* Clearing unfulfilled bounties at 9:30 PM stabilizes all escrowed liabilities ($J$) and finalizes the Lottery Pot ($L_{\text{pot}}$) precisely 30 minutes before the **10:00 PM Golden Fortune Lottery Draw & Daily Wealth Announcement**!
* **Poster Cancellation:**
  * Posters may manually cancel their bounty, but only after a **4-hour lock period** from posting (prevents grief-tagging).
  * On manual cancellation, the principal $P$ is refunded; the 10% tax is kept.

---

## 5. The Realm Slayer Leaderboard & Prestige Symbols

### 5.1 Strict Sanctioned Combat Policy (Anti-Farming Rule)
> [!IMPORTANT]
> The Slayer Leaderboard strictly counts **only sanctioned competitive kills**:
> 1. **Verified Bounty Hits:** Target had an active, funded contract on the Bounty Board.
> 2. **Official Colosseum Knockouts:** Delivered in a registered 1v1 duel or 2v2 team skirmish.
>
> *Unsanctioned wilderness kills, spawn ambushes, or killing an AFK friend do NOT increment `pvpKillsTotal` or killstreaks.*

### 5.2 Killstreak Rules & Reset Conditions
* **Killstreak Increments (+1):**
  * Claiming a verified **Bounty Contract Kill** in the wilderness.
  * Delivering a knockout in an official **1v1 or 2v2 Colosseum match**.
* **Killstreak Resets to 0:**
  1. Being knocked out in a Colosseum match.
  2. Being slain by another player in the wilderness.
  3. Disconnecting while combat-tagged (combat-log execution).
  4. **Any PvE death in the wilderness** (mobs, fall damage, lava, drowning, void). *(Maintains extreme survival discipline across the realm).*
* *Note:* All-time `killStreakBest` is permanently recorded and never resets.

### 5.3 Clean Iconic Prestige Symbols & Particle Auras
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

### 6.2 1v1 & 2v2 Matchmaking & Glory Elo Rating System
* **Queue:** Via Gladiator Master NPC or Bounty Board Terminal (party invite or public solo queue pairing).
* **Friendly Fire:** Suppressed between teammates in 2v2.
* **Glory Elo Rating Formulas:**
  * **Starting Baseline:** Every player starts at **1,000 Glory Elo**; rating floor is **500 Elo**.
  * **$K$-Factor:** Fixed at $K = 32$.
  * **1v1 Expected Probability:**
    $$E_A = \frac{1}{1 + 10^{(R_B - R_A) / 400}}$$
    $$\Delta R = \text{round}(32 \times (1 - E_A))$$
  * **2v2 Team Elo:** Team Elo is the exact average: $R_{\text{Team}} = \frac{R_1 + R_2}{2}$. The calculated $\Delta R$ applies equally to both teammates on each side.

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
