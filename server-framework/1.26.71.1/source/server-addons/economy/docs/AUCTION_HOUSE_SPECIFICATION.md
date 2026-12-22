# Central Bank Daily Crown Auction Specification

**Revision:** 2026-10-26 (America/Chicago)  
**Status:** Approved Master Design Document  
**Module:** `server-addons/economy`

**Latest user amendment (2026-10-26):** Bidding closes at **21:30 America/Chicago**; auction rewards and financial settlement occur at **22:00**. This supersedes the21:00close and immediate settlement examples below. Clarification is pending on whether existing anti-sniping extensions may continue to21:45 or21:30is a hard stop. Do not implement a guessed extension policy.

**Confirmed execution values (2026-10-26):** Every lot starts at **10 coins**. Auctions open at **00:00 America/Chicago** and close at **21:00**, with the approved soft-close rule. An operator explicitly sets the calendar's Day 1 date. After Day 24, auctions stop until an operator starts another calendar. These user-confirmed values supersede example starting bids below; development integration is approved, live deployment remains separately blocked.

---

## 1. System Overview & Core Principles

The **Daily Crown Auction** is an official server-wide prestige event running a curated single-item auction every day. It is designed to act as the primary currency sink for the realm's diamond-backed economy, funding the Royal Event Treasury ($T_{\text{royal}}$) and preventing currency hoarding without inflating survival progression.

### Core Architecture Principles:
1. **Curated Server Supply (No Player Listing Clutter):** Only the Crown auctions items. This prevents spam, protects the 20 upstairs player market stalls from cannibalization, and creates a focused daily appointment mechanic.
2. **Strict Diamond Backing Invariant:**
   $$C + J_{\text{jobs}} + J_{\text{arena}} + J_{\text{bounty}} + L_{\text{daily}} + L_{\text{mega}} + T_{\text{royal}} + E_{\text{auction}} + B = 10R$$
   * Active high bids are escrowed in $E_{\text{auction}}$.
   * On settlement: $\Delta E_{\text{auction}} = -W, \quad \Delta T_{\text{royal}} = +W, \quad \Delta B = 0$.
   * 100% of auction proceeds replenish the Royal Event Treasury. Zero fiat printing, zero diamond drift.
3. **The 21:00 Chicago "Golden Hour":**
   * Auction closes at **21:00 America/Chicago** (60 minutes before the 22:00 Lottery Draw, or 45 minutes if extended to the 21:15 hard cap).
   * Outbid players receive instant escrow refunds, recirculating coins into the evening lottery and bounty systems.
4. **Anti-Snipe "Soft-Close" Protocol:**
   * A bid placed within the final **2 minutes** (20:58–21:00) extends the auction timer by **3 minutes** (up to a hard cap of +15 minutes, ending at 21:15 max).
5. **Central Bank Teller Claim Settlement:**
   * All winnings are held safely offline in player claim accounts.
   * Items are claimed in person at the Central Bank Teller window, ensuring 100% safety against inventory overflow, despawning, and offline disconnects.

---

## 2. The Complete 24-Day Master Auction Calendar

*All equipment is delivered at **full durability** with **only the explicit enchantments listed**.*  
*Each bundle lot includes the physical vanilla 1.21 bundle holding its exact contents.*

| Day | Auction Lot | Delivery at Teller | Exact Contents & Enchantments | Category & Progression Role |
|:---:|---|---|---|---|
| **1** | **Diamond Pickaxe** ⛏️ | Single item | **1 Diamond Pickaxe:** Efficiency IV, Unbreaking III | **Tool:** Universal Day 1 starter workhorse. No Fortune/Mending to protect early scarcity. |
| **2** | **Master Angler’s Rod** 🎣 | Single item | **1 Fishing Rod:** Luck of the Sea III, Lure III, Unbreaking III, Mending I | **Utility:** The self-repairing God Rod! Generates continuous food and treasure for 22+ days. |
| **3** | **The Equestrian Pack** 🐎 | 2 Loose items | **1 Diamond Horse Armor + 1 Saddle** | **Exploration:** Uncraftable vanilla loot! Instant overland traversal before Elytras exist. |
| **4** | **Private Vault** 🔒 | Single stack | **2 Ender Chests** *(empty)* | **Logistics:** Establishes a 2-way cloud storage link (1 for home base, 1 for mining outpost). |
| **5** | **Sniper Bow** 🏹 | Single item | **1 Bow:** Power IV, Flame I, Infinity I, Unbreaking III | **Combat:** Formidable ranged firepower for Nether fortress raids and ghast defense. |
| **6** | **Enchanting Bundle** 📚 | 1 Bundle *(64/64)* | **15 Bookshelves, 1 Enchanting Table, 48 Lapis Lazuli** | **Utility:** Instant Level-30 enchanting table setup in 1 physical bundle! |
| **7** | **Netherite Ingot** 💥 | Single item | **1 Netherite Ingot** *(Template purchased separately at Teller)* | **Netherite:** The undisputed Week 1 showstopper! Early investor flex for 17+ days. |
| **8** | **Gold Reserve** 🧈 | Single stack | **8 Gold Blocks** *(equivalent to 72 Gold Ingots)* | **Material:** Raw gold wealth for crafting golden food, powered rails, or piglin bartering. |
| **9** | **Fortune III Book** ⛏️ | Single item | **1 Enchanted Book:** Fortune III | **Enchant:** Drops right after the Day 6 enchanting room to crack open stockpiled diamond ores. |
| **10** | **Feather Falling Boots** 👢 | Single item | **1 pair of Diamond Boots:** Feather Falling IV, Unbreaking III | **Armor:** The #1 most beloved boots in survival; eliminates fatal splat deaths. |
| **11** | **Alchemist’s Bundle** 🧪 | 1 Bundle *(49/64)* | **1 Brewing Stand, 8 Blaze Powder, 8 Nether Wart, 8 Fermented Spider Eyes, 8 Gunpowder, 16 empty Glass Bottles** | **Brewing:** Full brewing station unlock; fuels Strength, Speed, and Splash Weakness potions. |
| **12** | **Ender Cache** 🟢 | 2 loose stacks | **32 Ender Pearls (2 × 16)** | **Mobility:** Instant clutch traversal, escaping lava lakes, and cross-ravine movement. Source quantity updated 2026-10-28; refreshed native qualification is required before deployment. |
| **13** | **Totem of Undying** 🛡️ | Single item | **1 Totem of Undying** | **Relic:** High-stakes mid-season lifesaver for dangerous fortress and Deep Dark raids. |
| **14** | **Curing Pack** 🍏 | 1 stack + 2 loose potions | **2 regular Golden Apples + 2 Splash Potions of Weakness** *(standard duration)* | **Consumable:** Complete Zombie Villager curing kit! Immediately discount trading halls. |
| **15** | **Automation Bundle** ⚙️ | 1 Bundle *(48/64)* | **8 Hoppers, 8 Observers, 8 Sticky Pistons, 8 Redstone Repeaters, 8 Redstone Comparators, 8 Redstone Blocks** | **Engineering:** Instant farm automation, sorting systems, and flying machine components. |
| **16** | **Silk Touch Book** ⛏️ | Single item | **1 Enchanted Book:** Silk Touch I | **Precision:** Harvest ice, glass, ore blocks, and relocate Ender Chests intact. |
| **17** | **Tidal Striker** 🔱 | Single item | **1 Trident:** Impaling IV, Loyalty III, Unbreaking III | **Combat:** Marquee projectile weapon with lethal Bedrock rain/water damage and return-on-throw. |
| **18** | **Loyal Guardian Pack** 🐺 | 1 item + 1 stack | **1 Wolf Armor + 32 Armadillo Scutes** | **Companion:** Added in 1.21! Armadillo scute protection for your pet wolf; scutes allow repairs. |
| **19** | **Mending Book** 📖 | Single item | **1 Enchanted Book:** Mending I | **Enchant:** **The Anti-Slump Anchor:** The #1 holy grail book to permanently lock in all your gear! |
| **20** | **Nether Highway** 🧊 | Single stack | **64 Blue Ice blocks** | **Transit:** High-speed Nether boat highway construction ($72\text{ m/s}$) to link player bases. |
| **21** | **Deep Diver’s Helmet** 🤿 | Single item | **1 Diamond Helmet:** Respiration III, Aqua Affinity I, Unbreaking III | **Armor:** Specialized underwater breathing and rapid water excavation for ocean monuments. |
| **22** | **Experience Reserve** ✨ | Single stack | **64 Bottles o’ Enchanting** | **Utility:** Fuel high-level anvil combines and top off Mending gear without mob farming. |
| **23** | **Enchanted Golden Apple** 🍎 | Single item | **1 Enchanted Golden Apple** | **Relic:** Uncraftable survival holy grail! The ultimate high-stakes pre-finale bidding war. |
| **24** | **Champion’s Blade** ⚔️ | Single item | **1 Diamond Sword:** Sharpness V, Looting III, Unbreaking III, Mending I | **The Grand Finale:** The definitive melee blade ready for realm prestige and bounty duels! |

---

## 3. Delivery Architecture: The Teller Claim Desk

### The Problem with Direct Chest/Inventory Drops:
1. Multi-item non-stackable lots (e.g. Day 3: Saddle + Horse Armor) cannot physically share a single vanilla bundle ($128/64$ capacity).
2. Direct inventory pushes fail if the winning player is offline, in the Nether, dead, or has a full inventory.
3. Depositing into market chests can conflict with player stock or rental expiration.

### The Solution: Bank Teller Claims Protocol
```
[21:00 Settlement] 
       │
       ▼
[Escrow Committed] ──► [Write AuctionClaimRecord to Ledger] ──► [Realm Broadcast Chime]
                                      │
                                      ▼
                        [Player visits Bank Teller]
                                      │
                         [Inventory Free Slot Check]
                                      │
                        ┌─────────────┴─────────────┐
                        ▼                           ▼
                 [Slots >= Items]            [Slots < Items]
                        │                           │
                [Dispense Items]            [Alert: Make Space]
                [Flag: claimed=true]        [Claim Retained]
```

### Teller Claim Rules:
* **Single Items:** Dispensed directly (e.g., Pickaxe, Netherite Ingot, Books).
* **Bundle Lots (Days 6, 11, 15):** Dispensed as **1 physical `minecraft:bundle`** containing the exact pre-packed items.
* **Loose Multi-Item Lots (Days 3, 14, 18):** Dispensed as distinct items/stacks into separate inventory slots (e.g., Day 3 gives $1\times\text{ Armor} + 1\times\text{ Saddle}$ across 2 free inventory slots).

---

## 4. Technical Data Contracts (`types.ts` Integration)

```typescript
export interface AuctionLotDefinition {
  day: number;
  lotId: string;
  displayName: string;
  category: 'tool' | 'utility' | 'exploration' | 'logistics' | 'combat' | 'enchant' | 'material' | 'relic' | 'companion' | 'armor';
  minStartingBid: number; // e.g. 10 coins for common, 25 for relics
  minIncrement: number;   // max(2 coins, 5%)
  deliveryType: 'single_item' | 'bundle' | 'loose_items' | 'single_stack';
  bundleCapacity?: string; // e.g. '64/64', '49/64'
  items: Array<{
    typeId: string;
    amount: number;
    nameTag?: string;
    enchantments?: Record<string, number>;
  }>;
}

export interface ActiveAuctionState {
  day: number;
  lotId: string;
  currentBid: number;
  highBidderAccountId: string | null;
  startEpochMs: number;
  endEpochMs: number;
  extensionsCount: number; // Max 5 extensions (+15 min hard cap)
  settled: boolean;
}

export interface AuctionClaimRecord {
  claimId: string;
  auctionDay: number;
  winnerAccountId: string;
  winningBidAmount: number;
  items: Array<{
    typeId: string;
    amount: number;
    nameTag?: string;
    enchantments?: Record<string, number>;
    isBundle?: boolean;
    bundleContents?: Array<{ typeId: string; amount: number }>;
  }>;
  settledTimestamp: number;
  claimed: boolean;
  claimedTimestamp?: number;
}
```

---

## 5. Economic Policy & Integration

1. **100% Treasury Replenishment ($T_{\text{royal}}$):**
   * $100\%$ of winning bids directly credit the Royal Event Treasury ($T_{\text{royal}}$).
   * Every single coin spent on daily auctions is recycled into the community to perpetually fund:
     * **Civic Rampage Bounties** ($50\text{ coins}$) on 5-kill streak bosses.
     * **Wilderness Ascension Payouts** ($200\text{ coins}$) for 10-kill champions.
     * **Saturday Mega Lottery Jackpots** ($200\text{ coins}$) every weekend.
2. **Zero Auction Coin Burn ($\Delta B = 0$):**
   * Auction proceeds are not destroyed. The central diamond backing remains fully liquid and allocated to public server events.
3. **Escrow Safety:**
   * When outbid, the previous high bidder's coins are refunded to their central bank available balance in the **same transaction tick**, allowing immediate bidding re-entry or lottery ticket purchases before 21:59.

