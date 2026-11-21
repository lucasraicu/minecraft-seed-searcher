# Colosseum Arena, Bounty Board & Slayer Leaderboard: Master Implementation Plan

> **Document Status:** Authoritative Master Plan (Updated with User-Approved Rules)  
> **Target Environment:** Minecraft Bedrock Dedicated Server (BDS 1.21+ / Script API 1.26.x)  
> **Integrations:** Central Bank & Player Economy (`schemaVersion: 2` / target `3`), GraveStones (`Grave_B` v2.0.8), BedrockAdvancements (`BedrockAdvancements`), and 64-Grid Realm Monument.

---

## 1. Executive Summary

This plan consolidates all combat and justice features into the centralized **Gladiator Plaza**:
1. **The Colosseum Arena (`structures/arena_colosseum.mcstructure`)**: An automated 1v1 and **2v2 team skirmish** arena deployed from the $43 \times 27 \times 43$ converted structure. Features **Zero-Loss Knockout Intercept** (lethal damage intercepted at 1 HP, 0 gear loss, no gravestones spawned) paired with a **6-second Pit "GG & Handshake" sequence** before a smooth return to the plaza.
2. **The Colosseum Bounty Board (`structures/bounty_board_monument.mcstructure`)**: An $11 \times 9 \times 5$ neoclassical notice obelisk positioned in the **Colosseum Forecourt / Gladiator Plaza**. Houses active wanted targets' heads, an interactive terminal lectern, and the **Apex Slayer Pedestal**.
3. **The Realm Slayer Leaderboard**: Strictly counts **Sanctioned Kills Only** (bounty contract hits + colosseum knockouts; zero wilderness kill-farming). The #1 Slayer receives the **`👑` Golden Spark Crown**; the #1 Richest receives the **`$` Emerald Sparkles**.
4. **Enhanced Combat Additions**:
   * **Hunter Abilities:** Compass Tracking (30s interval), Silent Stalker (muffled footsteps within 100m), Executioner Sense (red blood trail below 4 hearts).
   * **Huntee (Target) Abilities:** Heartbeat Warning (within 150m), Adrenaline Dash (Speed II for 5s on first damage, 2m cooldown), Turn the Tables (+3 Hearts & 5-coin reward on killing a hunter).
   * **The Dual-Pool Bounty Model (50 Civic + 50 Player = 100 Max):** The server holds a dedicated 50-coin Game Bounty Pot funded by combat fee overflow. Hitting a 5-kill Rampage automatically stakes the 50-coin Civic Bounty on the Outlaw. Players can add up to 50 coins in player-posted bounties (100 coins total max jackpot). If the Outlaw survives until 9:30 PM, they earn the 50-coin civic bounty + 50% of player bounties (game pot empties and refills from fees). If slain, the hunter wins the entire combined pot.
   * **The 4-Tier Universal Fee Waterfall & Mega Jackpot:** All server transaction fees flow into Daily Lottery Pot (up to 50, nightly 10 PM draw) $\to$ Game Bounty Pot (up to 50, auto-stakes 5-kill Rampage) $\to$ Grand Mega Jackpot Reserve (up to 200, triggers ticket sales at 200c, draws Saturday 10 PM) $\to$ Permanent Burn (overflow only when all 300 coins in reserves are full).
   * **Anti-Combat-Log Punishment:** Rage-quitting while combat-tagged instantly awards the kill/bounty and spawns their GraveStone.
   * **Colosseum Wager Tiers:** 5, 10, and 25 coins per player (1v1 and 2v2).
   * **Glory Elo (Colosseum-Only):** Glory Elo is **100% exclusive to the Colosseum Arena** (zero Elo is awarded or lost from wilderness bounty hunts). Base 1,000, Floor 500, $K=32$, 2v2 team averaging. Disconnected 2v2 teammate forfeits payout/Elo; solo clutcher wins 100% of team purse.
   * **Cumulative Killstreak Powers & Ascension (3, 5, 7, 10 Kills):** 3-4 Kills: Speed I (5s) + full hunger on kill; 5-6 Kills: permanent Speed I + Night Vision + Flame Strikes (2.5s) + 2 Golden Hearts on kill; 7-9 Kills: Thunderclap Crits (1.5s slow) + Phoenix Defiance (1-time shockwave + 4 hearts + Speed II for 4s) + Hunter Radar accelerates to 5s updates; 10 Kills: Gladiator Ascension (instant 100-coin jackpot + Hall of Fame retirement + graceful streak/power reset to 0).

```mermaid
flowchart TD
    subgraph Economy ["Central Bank Core & Fee Waterfall"]
        CB["Bank Escrow Ledger (J_bounties, J_arena)"]
        LP["Daily Lottery Pot (Cap: 50, Nightly 10 PM)"]
        GP["Game Bounty Pot (Cap: 50, 9:30 PM Survival)"]
        MEGA["Grand Mega Jackpot Reserve (Cap: 200, Saturday 10 PM)"]
        BURN["Permanent Currency Burn (Overflow Only)"]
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
        TRACK["2-Coin Compass Tracker"] -->|30s Interval Update| HUNT["Hunter (Silent Footsteps, Executioner Sense)"]
        HUNT -->|Within 150m| CHILL["Huntee Heartbeat: You feel eyes watching you..."]
        CHILL -->|First Damage Taken| DASH["Huntee Adrenaline Dash: Speed II for 5s"]
        DASH -->|Combat Tag 10s| ENGAGE["PVP Battle"]
        ENGAGE -->|Hunter Slayed by Huntee| COUNTER["Turn the Tables: Huntee gets +3 Hearts & 5 Coins"]
        ENGAGE -->|Target Eliminated| WIN["Hunter gets 100% Coins, Poster gets Head"]
        WIN -->|Credit Hunter Escrow| CB
        WIN -->|Increment Kill Count & Streak| LB
        ENGAGE -->|Target Survives past 9:30 PM| SURVIVE["Outlaw gets 50% Bounty, 50% Refunds"]
        ENGAGE -->|Disconnect while Tagged| EXEC["Combat-Log Execution: GraveStone Spawns"]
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

### 3.1 The 4-Tier Universal Fee Waterfall & Protected Reserves
> [!IMPORTANT]
> **Zero Unbacked Currency:** All combat and market systems strictly preserve the universal banking invariant:
> $$C + J_{\text{total}} + L_{\text{daily}} + B_{\text{pot}} + L_{\text{mega}} + B_t = 10R$$
> All server transaction fees (1-coin diamond withdrawal fees, 5% market stall sales tax, stall tier upgrades, Colosseum 10% match fees, 2-coin tracker compass licenses, and 10% bounty posting taxes) flow into an automatic 4-tier waterfall:
> 1. **Daily Lottery Pot ($L_{\text{daily}}$):** Fills up to **50 Coins** ($5\text{ Diamonds}$) first. Dedicated to the nightly 10:00 PM Chicago Golden Fortune Draw. Tickets cost 5 coins (max 2 tickets per player).
> 2. **Game Bounty Pot ($B_{\text{pot}}$):** Once the daily lottery pot is full ($L_{\text{daily}} = 50$), excess fees flow into the server's **Game Bounty Pot** up to **50 Coins** ($5\text{ Diamonds}$). This pot automatically funds Civic Bounties for 5-kill Rampages (survived at 9:30 PM Chicago).
> 3. **Grand Mega Jackpot Reserve ($L_{\text{mega}}$):** Once both daily pots are at capacity ($50 + 50 = 100\text{ Coins}$), 100% of excess fees flow into the **Grand Mega Jackpot Reserve** up to **200 Coins** ($20\text{ Diamonds}$).
>    * **Threshold-Triggered Ticket Sales:** The instant the reserve hits **200 Coins**, server-wide fanfare sounds and ticket sales unlock (10 coins/ticket, max 3 tickets per player).
>    * **Climax Drawing Schedule:** The draw is scheduled for the **upcoming Saturday at 10:00 PM Chicago time**. (If triggered on Saturday after 8:00 PM Chicago, the draw rolls over to the following Saturday at 10:00 PM, guaranteeing players at least 7 days to purchase tickets).
> 4. **Permanent Currency Burn ($B_t$):** Only once *all three* reserves (Daily Lottery 50 + Game Pot 50 + Mega Jackpot 200 = 300 Coins total) are at maximum capacity are excess server fees permanently destroyed.
>
> **Day 1 Genesis Guarantee:** Backed by 15 vault diamonds, the Central Bank initializes $L_{\text{daily}} = 50$ and $B_{\text{pot}} = 50$ on Day 1, ensuring both the Daily Lottery and Civic Bounties are 100% active from the moment the realm opens.

### 3.2 Financial Matrix & Dual-Pool Capacities

All fees and payouts harmonize strictly with the server's universal diamond-backing invariant ($1\text{ Diamond} = 10\text{ Coins}$):

| Feature / Action | Preset Amount | Destination / Accounting Flow | Purpose & Invariant Rule |
| :--- | :---: | :--- | :--- |
| **Daily Golden Fortune Lottery** | **50 Coins Cap** | Tier 1 Waterfall $\to$ $L_{\text{daily}}$ | Nightly draw at 10:00 PM Chicago. Tickets: 5 Coins (max 2/player). |
| **Game Bounty Pot (Civic)** | **50 Coins Cap** | Tier 2 Waterfall $\to$ $B_{\text{pot}}$ | Auto-stakes 50-coin civic bounty on 5-kill Rampage. Survived at 9:30 PM. |
| **Grand Mega Jackpot** | **200 Coins Cap** | Tier 3 Waterfall $\to$ $L_{\text{mega}}$ | Threshold trigger (200c reached) $\to$ Draws upcoming Saturday 10 PM. Tickets: 10 Coins (max 3/player). |
| **Player Bounty Contracts** | **10 to 50 Coins** | Debited from Poster $\to$ Escrow ($J_{\text{bounty}}$) | Multiples of 10 ($10, 20 \dots 50$). Zero fractional carry. |
| **Per-Target Aggregate Cap** | **100 Coins Max** | 50 Civic ($B_{\text{pot}}$) + up to 50 Player-posted ($J_{\text{bounty}}$) | **Dual-Pool Cap:** Total bounty cannot exceed 100 coins (10 Diamonds). |
| **No Outlaw Bond** | **0 Coins Seized** | Targets keep 100% of their money | **No Seizures:** Zero money deducted from a player's account for getting a killstreak. |
| **Bounty Posting Tax** | **10%** *(1–5 Coins)* | Debited from Poster $\to$ Fee Waterfall | Non-refundable fee tops up Daily (50) $\to$ Game Pot (50) $\to$ Mega (200) $\to$ Burn. |
| **Bounty Tracker Compass** | **2 Coins** | Hunter payment $\to$ Fee Waterfall | 2-coin license fee tops up Daily (50) $\to$ Game Pot (50) $\to$ Mega (200) $\to$ Burn. |
| **Colosseum Tier 1 Wager** | **5 Coins** / player | Debited from Combatants $\to$ Escrow ($J_{\text{colosseum}}$) | 100% self-funded by fighters. 1v1: 9 to winner, 1 fee. 2v2: 18 to winners. |
| **Colosseum Tier 2 Wager** | **10 Coins** / player | Debited from Combatants $\to$ Escrow ($J_{\text{colosseum}}$) | 100% self-funded by fighters. 1v1: 18 to winner, 2 fee. 2v2: 36 to winners. |
| **Colosseum Tier 3 Wager** | **25 Coins** / player | Debited from Combatants $\to$ Escrow ($J_{\text{colosseum}}$) | 100% self-funded by fighters. 1v1: 45 to winner, 5 fee. 2v2: 90 to winners. |
| **Colosseum Match House Fee** | **10% of Pot** | Tops up Fee Waterfall | 100% inward fee flow. Preserves banking conservation. |
| **Withdrawal & Market Fees** | **1c / 5% Tax** | Tops up Fee Waterfall | Central Bank & Stall fees recycle into pots before burning. |

### 3.3 The Grand Mega Jackpot & Daily Lottery Specification

#### 1. Daily Golden Fortune Lottery (Nightly 10:00 PM Chicago):
* **Pot Size:** Exactly **50 Coins** ($5\text{ Diamonds}$).
* **Ticket Price:** **5 Coins** per ticket.
* **Purchase Limit:** **Maximum 2 tickets** per player per day ($10\text{ Coins}$ max commitment).
* **Quorum Requirement:** **Minimum 2 distinct player accounts** must purchase tickets for the draw to execute.
  * *Quorum Fail / Rollover:* If fewer than 2 distinct players enter by 10:00 PM Chicago, the draw does not execute. The 50-coin pot and all active purchased tickets **roll over to the next evening at 10:00 PM Chicago**. Ticket sales remain open.
* **Ticket Payment Destination:** All 5-coin ticket payments flow directly into the **4-Tier Fee Waterfall** (funding tomorrow's Daily Pot $\to$ Game Bounty Pot $\to$ Mega Reserve $\to$ Burn).
* **Payout & Offline Settlement:** The winning ticket is chosen via deterministic seed; the 50 coins are credited directly to the winner's available bank balance (supports offline crediting).

#### 2. The Grand Mega Jackpot (Threshold-Triggered with Saturday 10:00 PM Climax):
* **Pot Size:** Exactly **200 Coins** ($20\text{ Diamonds}$).
* **Trigger Mechanism:** Activates the instant the fee waterfall accumulates **200 Coins** in reserve.
* **Server Fanfare Broadcast:**
  ```text
  §6§l[MEGA JACKPOT ACTIVATED] §eThe 200-Coin Mega Jackpot is primed! Tickets are now available at the Bank Lectern!
  ```
* **Draw Schedule & Frequency:**
  * Held on the **upcoming Saturday at 10:00 PM Chicago time**.
  * *Buffer:* If the 200c threshold is reached on Saturday after 8:00 PM Chicago, the draw rolls over to the *following* Saturday at 10:00 PM (guarantees a 26h to 7d window).
  * *Natural Frequency:* Recurs approximately **every 1 to 2 weeks** based on 15–20 player server transaction velocity.
* **Ticket Price & Limits:**
  * **Ticket Price:** **10 Coins** per ticket ($1\text{ Diamond}$).
  * **Purchase Limit:** **Maximum 3 tickets** per player per Mega Draw ($30\text{ Coins}$ max cap to prevent tycoon monopolies).
* **Quorum Requirement:** **Minimum 3 distinct player accounts** must enter.
  * *Quorum Fail / Rollover:* If fewer than 3 distinct accounts enter by Saturday 10:00 PM, the draw rolls over to the **following Saturday at 10:00 PM Chicago**. Tickets remain valid and sales continue.
* **Ticket Payment Destination:** 100% of 10-coin ticket sales route directly into the **4-Tier Fee Waterfall**, accelerating the refilling of future pots.
* **Payout & Ceremony:**
  * Winner receives **200 Coins** ($20\text{ Diamonds}$) credited directly to their bank account (offline supported).
  * Realm-wide fireworks at the Colosseum/Bank, `random.totem` sound, and broadcast:
    ```text
    §6§lGRAND MEGA JACKPOT WINNER§r
    §e<PlayerName> won the 200-Coin Grand Mega Jackpot!
    ```
  * Pot resets to 0 and refilling begins.

---

## 4. User-Approved Bounty Hunting & Survival Mechanics

### 4.1 Strict Domain Separation (Arena Knockouts NEVER Claim Bounties, Bounties NEVER Award Elo)
> [!IMPORTANT]
> **1. Colosseum Arena Knockouts can NEVER fulfill or claim a Bounty Board contract.**
> * Prevents friends from staging a private 1v1 Colosseum match to cash out a 100-coin bounty safely without risk or item loss.
> * Bounties can only be executed in the open world outside safe zones (`!insideBank && !insideColosseum`).
>
> **2. Wilderness Bounties NEVER award or deduct Glory Elo.**
> * Glory Elo is strictly reserved for structured, sanctioned **Colosseum Arena matches** (1v1 & 2v2).
> * Slaying an outlaw or wanted target in the wilderness awards **Coins**, the **Severed Player Head**, and increments the **Slayer Kill Count & Killstreak**, but alters **0 Elo**. This protects competitive gladiatorial ranking from open-world third-partying or ambush imbalances.

### 4.2 🏹 Hunter Abilities
* **Compass Tracking (2 Coins):** The Lodestone Compass updates every 30 seconds pointing toward the target's general vicinity across the 2048 x 2048 border. (Held action-bar fallback qualified).
  * **⚡ Radar Overdrive (Against 7+ Kill Targets):** For targets on a 7+ killstreak, compass tracking updates accelerate from 30 seconds to **every 5 seconds** (near real-time tracking) to assist hunters in coordinating to stop the Outlaw before Ascension!
* **Silent Stalker:** The hunter's footstep and block-vibration sounds are completely silenced when within 100 blocks of the target.
* **Executioner Sense:** The target leaves a faint red particle blood trail when below 4 hearts (critical HP).

### 4.3 🛡️ Huntee (Wanted Target) Abilities
* **Heartbeat Warning:** The target hears a pulsing heartbeat audio cue (`note.bass` rhythm) when an active tracking hunter enters within 150 blocks, accompanied by the action bar alert:  
  `§c"You feel eyes watching you... a hunter is near."`
* **Adrenaline Dash:** The first time the huntee takes damage from a hunter, they receive a **5-second burst of Speed II** (2-minute cooldown) to maneuver or escape.
* **Turn the Tables (Counter-Kill Defense):**
  * If the huntee kills an active tracking hunter:
    * The huntee instantly heals **+3 Hearts** (baseline wanted defense, 0 streak required).
    * **Origin of the 5-Coin Reward:** Transferred **directly from the defeated hunter's bank account** to the huntee (`min(5, hunter.balance)`). Zero coins are minted from thin air, and zero coins are deducted from the active bounty pool on the board.
    * The dead hunter's tracking compass breaks.
    * **The bounty on the huntee remains 100% intact on the board** for other hunters to pursue until 9:30 PM!

### 4.4 The 50+50 Dual-Pool Bounty Model & 9:30 PM Survival Payoff
* **The 5-Kill Rampage Trigger (50-Coin Civic Seed):**
  * The moment any player reaches 5 kills, the server automatically stakes the **50-Coin Civic Bounty** from the Game Bounty Pot ({	ext{pot}} 	o J_{	ext{bounty}}$) onto their head.
  * Server broadcast: `§c[RAMPAGE] <Player> is on a 5-Kill Rampage! The Realm has posted a 50-Coin Civic Bounty on their head!`
  * **Player-Posted Pool (+50 Coins Max):** Rivals can add their own bounties on top of the Outlaw, up to a player cap of **50 Coins**.
  * **Grand Total Max Bounty:** **100 Coins** (	ext{ Civic} + 50	ext{ Player}$).
* **Event-Driven & Once Per Streak:**
  * Rampages trigger immediately whenever a 5-kill streak is achieved.
  * Each streak is eligible for the 50-coin Game Pot **once**. Surviving to 9:30 PM pays out the reward; staying alive to subsequent days does not grant repeated free civic pots on the same streak.
* **If the Outlaw SURVIVES until 9:30 PM (Chicago Civil Time):**
  * **Civic Pot:** Outlaw wins the **entire 50-Coin Civic Bounty** transferred directly to their bank account!
  * **Player Pot:** Outlaw wins **50% of the player-posted pool** (up to 25 coins); remaining 50% refunds to posters (posting fees retained).
  * **Total Outlaw Winnings:** Up to **75 Coins** in cash!
  * The Game Bounty Pot empties to 0 and naturally **refills back to 50 Coins** as new combat fees flow in.
* **If a Hunter SLAYS the Outlaw before 9:30 PM:**
  * **The Hunter wins:** **100% of both pots** (up to **100 Coins** cash)!
  * The original player poster receives the outlaw’s **Severed Player Head** (engraved with streak lore) for the Plaza Monument.
  * The Game Bounty Pot empties to 0 and naturally refills back to 50 Coins from subsequent fees.
* **Same-Day vs. Next-Day Posting:** Contracts posted before 8:30 PM expire at 9:30 PM that evening; contracts posted after 8:30 PM roll over to 9:30 PM the following calendar date.
* **Manual Cancellation:** Posters may cancel their contract only after a **4-hour lock period** (refunds unfulfilled principal, keeps 10% tax).

### 4.5 Disconnect Policy: Colosseum vs. Wilderness

| Environment | Disconnect Outcome | Inventory / Gear | Financial / Bounty Settlement |
| :--- | :--- | :--- | :--- |
| **Colosseum Arena** | **Instant Match Forfeit** *(Zero Gear Loss)* | **100% Kept.** No death occurs; no GraveStone spawns. Player spawns at full health in the plaza on next login. | Match is awarded to the opponent. The forfeiting player's match wager (if any) is surrendered to the victor. |
| **Wilderness Combat** *(Combat-Tagged by Hunter)* | **Anti-Combat-Log Execution** *(Rage-Quit Penalty)* | **Protected in GraveStone.** A death event is forced at their logout coordinate. Gear enters their GraveStone (safe from despawn/void, but requires retrieval). | Tagging hunter is credited with the verified bounty kill: receives the escrowed coins + trophy head. |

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
  4. **Any PvE death in the wilderness** (mobs, fall damage, lava, drowning, void).
* *Note:* All-time `killStreakBest` is permanently recorded and never resets.

### 5.3 Finalized Cumulative Killstreak Powers & Ascension (3, 5, 7, 10 Kills)
Universal PvP perks active in both Colosseum arena duels and open-world combat (cumulative: earlier perks are never lost as you advance):

* **🔥 3–4 Kills — Momentum:**
  * **On Every Kill:** Grants **Speed I for 5 seconds** + **100% Full Hunger & Saturation Refill** (enables immediate repositioning without stopping to eat).
  * **Visual:** Subtle white wind trails swirling behind footsteps on kill.

* **⚡ 5–6 Kills (Outlaw Trigger) — Rampage Aura:**
  * **Permanent Passives:** Permanent **Speed I** + permanent **Night Vision** while the streak remains active.
  * **On Every Melee Hit:** **Flame Strikes** (ignites enemies for **2.5 seconds**, dealing ~1 heart fire tick, screen shake, and halting natural healing).
  * **On Every Kill:** Grants **+2 Golden Absorption Hearts** (30s shield protecting red HP; refreshes on kill) + **100% Full Hunger Refill**.
  * **Civic Bounty Seed:** Server automatically stakes the **50-Coin Civic Bounty** from the Game Bounty Pot; player bounties open up to +50 coins.

* **👑 7–9 Kills — Wrath of the Warlord:**
  * **On Jump Crits:** **Thunderclap Crits** (crackling thunder sound effect + inflicts **1.5s Slowness I** on the victim, preventing low-HP runners from fleeing).
  * **On Fatal Hit:** **Phoenix Defiance** (*strictly ONE-TIME-PER-STREAK lifeline*):
    * 💥 Kinetic Shockwave blasts all nearby enemies backward 5 blocks.
    * ❤️ Instantly heals to **4 Hearts**.
    * ⚡ Grants **Speed II for 4 seconds** to make an emergency escape.
    * 🔔 Deep resonant temple gong tolls across the realm.
    * 🚫 Safety net is permanently consumed for that streak.
  * **Radar Overdrive:** Hunter tracking compasses now update **every 5 seconds** against this target.
  * *Keeps all Tier 1 & 2 passives (Perm Speed I, Night Vision, Flame Strikes, Golden Hearts, hunger refill).*

* **🏆 10 Kills — Gladiator Ascension (Ultimate Gauntlet Completion):**
  * Slaying your 10th consecutive opponent completes the ultimate PvP gauntlet!
  * **Cashout:** The player is awarded an immediate **100-Coin Ascension Jackpot** (10 Diamonds) credited directly to their bank account (funded from the target's active bounty escrow + Game Pot reserves).
  * **Hall of Fame:** Server-wide broadcast: `§6[ASCENSION] <Player> has achieved a 10-Kill Gladiator Ascension and retired to the Hall of Fame!`
  * **Graceful Reset:** The player's active killstreak, powers, and bounties **gracefully reset to 0**. This rewards the player with the ultimate payday while preventing permanent god-mode server dominance.

### 5.4 Clean Iconic Prestige Symbols & Particle Auras
No text clutter or rank numbers above heads:

| Status | Nameplate Above Head | Chat Appearance | Visual Particle Aura |
| :--- | :--- | :--- | :--- |
| **👑 #1 Realm Slayer** | **`👑 PlayerName`** *(in gold)* | `👑 PlayerName: Let's duel` | A subtle ring of **Golden Sparks** (`minecraft:wax_particle`) orbiting 0.3 blocks above their head like a crown. |
| **$ #1 Realm Tycoon** | **`$ PlayerName`** *(in green)* | `$ PlayerName: Restocked stalls` | A gentle shimmer of **Emerald Sparkles** (`minecraft:villager_happy`) drifting off their shoulders. |
| **👑 $ Dual God** | **`👑 $ PlayerName`** | `👑 $ PlayerName: I run this realm` | **Both** golden crown halo and emerald sparkles active simultaneously. |

* **Real-Time Dethrone Alerts:** Server chimes with a realm-wide alert whenever a new leader takes the crown or dollar sign.
* **Daily Broadcast:** Proclaims the reigning Slayer and Tycoon alongside the Lottery Draw.

---

## 6. Colosseum Arena (1v1 & 2v2 Skirmishes)

### 6.1 Pit "GG & Handshake" Match Resolution (No Infirmary Needed)
* **Zero-Loss Knockout Intercept:** At lethal damage (health $\le$ damage), the blow is cancelled. Defeated player drops to their knees with a white barrier shield (`resistance 255`).
* **Instant Full Health:** Both fighters restored to 100% HP.
* **6-Second Voice Chat Window:** Both fighters remain on the sand for 6 seconds to exchange "ggs" in proximity voice chat while fireworks shoot overhead.
* **Smooth Plaza Return:** An action bar countdown rings (`Exiting in 5... 4... 3... 2... 1...`) $\to$ both are teleported to the Gladiator Plaza in front of the Bounty Board.

### 6.2 1v1 & 2v2 Matchmaking & Glory Elo Rating System
* **Colosseum Exclusivity:** Glory Elo is **100% exclusive to registered Colosseum Arena matches**. Slaying targets in open-world wilderness bounty hunts awards coins and heads, but **never modifies Glory Elo** (0 Elo awarded, 0 Elo deducted).
* **Queue:** Via Gladiator Master NPC or Bounty Board Terminal (party invite or public solo queue pairing).
* **Friendly Fire:** Suppressed between teammates in 2v2.
* **Glory Elo Rating Formulas:**
  * **Starting Baseline:** Every player starts at **1,000 Glory Elo**; rating floor is **500 Elo**.
  * **$K$-Factor:** Fixed at $K = 32$.
  * **1v1 Expected Probability:**
    $$E_A = \frac{1}{1 + 10^{(R_B - R_A) / 400}}, \qquad \Delta R = \text{round}(32 \times (1 - E_A))$$
  * **2v2 Team Elo:** Team Elo is the exact average: $R_{\text{Team}} = \frac{R_1 + R_2}{2}$. The calculated $\Delta R$ applies equally to both teammates on each side.
  * **2v2 Disconnect Rule:** A disconnected 2v2 teammate receives **0 coins and 0 Elo gain**. If their solo partner clutches and wins 1v2, that partner receives the **entire 90% team purse**!
  * **Draws:** Match exceeding 5 minutes or simultaneous final knockouts results in a DRAW (100% stake refunds, 0 fees, 0 Elo change).

### 6.3 100% Automated Settlement
All points, Glory Elo, coin wagers, bounty transfers, and crown transfers execute **instantaneously and automatically** in the background.

---

## 7. Technical Architecture & File Plan

| Component | Target File | Description |
| :--- | :--- | :--- |
| **Monuments** | [`structures/arena_colosseum.mcstructure`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/structures/arena_colosseum.mcstructure) | Converted $43 \times 27 \times 43$ Colosseum. |
| | [`structures/bounty_board_monument.mcstructure`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/structures/bounty_board_monument.mcstructure) | Generated $11 \times 9 \times 5$ Bounty Board Monument. |
| **Config** | `server-addons/economy/config/colosseum_config.json` | Decoupled plaza/arena origin, pit bounds, gate coords, and fee values. |
| **Bounty Core** | `server-addons/economy/src/gameplay/bounty_engine.ts` | Ledger persistence, 100-coin aggregate cap, 10% lottery tax, 9:30 PM 50% survival payoff. |
| **Tracker Core** | `server-addons/economy/src/gameplay/bounty_tracker.ts` | 30s compass updates, 100m silent footsteps, 150m heartbeat warning, critical blood trail. |
| **Anti-Combat-Log** | `server-addons/economy/src/gameplay/combat_logger.ts` | 10s combat tag tracking, disconnect execution, gravestone spawn. |
| **Slayer Core** | `server-addons/economy/src/gameplay/slayer_leaderboard.ts` | Sanctioned kill filter, streak tracker, `👑` and `$` particle aura loop. |
| **Colosseum Core** | `server-addons/economy/src/gameplay/colosseum_engine.ts` | State machine, 1v1 & 2v2 queues, knockout intercept, pit GG sequence, wager settlement, Elo. |
| **Combat UI** | `server-addons/economy/src/gameplay/combat_forms.ts` | Unified ActionForms for Bounties, Compass acquisition, Slayer rankings, and Colosseum wagers. |
| **Tests** | `tests/bounty_engine_test.mjs` | Automated tests for escrow conservation, lottery split, and 9:30 PM survival payout. |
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
   * Implement 1v1/2v2 queue, friendly-fire cancellation, 5/10/25 coin wager escrow, and Elo math.
4. **Stage 4: Bounty Engine, Tracker Compass & Anti-Combat-Log**
   * Wire bounty contracts with 10% Lottery Pot tax, 2-coin compass tracking, 150m heartbeat chill, and disconnect punishment.
5. **Stage 5: Slayer Leaderboard & Prestige Crown/Dollar Sparkles**
   * Implement sanctioned-only kill counter, 9:30 PM survival settlement, `👑` golden halo sparks, and `$` emerald sparkles.
6. **Stage 6: Integrated Regression & Client Qualification**
   * 100% pass across banking test suite and new combat tests; qualify on touch and keyboard/mouse.
