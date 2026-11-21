# 5-Feature Economy Expansion Specification

This document defines the architecture, data schemas, mathematical invariants, UI wireframes, and file-by-file implementation plan for the 5 approved features in the Central Bank & Player Economy system.

---

## 1. Feature-to-File Implementation Map

| # | Feature | Primary Core Engine File | Primary Gameplay / UI File | Integration & Storage File |
|---|---|---|---|---|
| **1** | **10% Diamond Cash-Out Fee** | [`server-addons/economy/src/core/engine.ts`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/core/engine.ts) | [`server-addons/economy/src/gameplay/teller_ui.ts`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/gameplay/teller_ui.ts) | [`server-addons/economy/src/core/types.ts`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/core/types.ts) |
| **2** | **5% Market Sales Tax** | [`server-addons/economy/src/core/engine.ts`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/core/engine.ts) | [`server-addons/economy/src/gameplay/stall_ui.ts`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/gameplay/stall_ui.ts) | [`server-addons/economy/src/core/ledger.ts`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/core/ledger.ts) |
| **3** | **Direct Wire Transfer (`/pay` & Card)** | [`server-addons/economy/src/core/engine.ts`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/core/engine.ts) | [`server-addons/economy/src/gameplay/chat_and_commands.ts`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/gameplay/chat_and_commands.ts) | [`server-addons/economy/src/gameplay/card_ui.ts`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/gameplay/card_ui.ts) |
| **4** | **Central Market Directory ("Yellow Pages")** | [`server-addons/economy/src/core/engine.ts`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/core/engine.ts) | [`server-addons/economy/src/gameplay/directory_ui.ts`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/gameplay/directory_ui.ts) | [`server-addons/economy/src/gameplay/teller_ui.ts`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/gameplay/teller_ui.ts) & [`card_ui.ts`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/gameplay/card_ui.ts) |
| **5** | **Offline Receipts & Auto-Restock Buffer** | [`server-addons/economy/src/core/engine.ts`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/core/engine.ts) | [`server-addons/economy/src/gameplay/stall_ui.ts`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/gameplay/stall_ui.ts) | [`server-addons/economy/src/runtime/bank.ts`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/runtime/bank.ts) |

---

## 2. Feature Detailed Specifications

### Feature 1: 10% Diamond Cash-Out Fee (Exit Sink)
* **Goal**: Discourage diamond hoarding cycles, anchor coin value, and establish a continuous deflationary burn.
* **Mechanism**:
  * **Deposit**: $1\text{ diamond} = 10\text{ coins}$ (0% fee).
  * **Withdrawal**: Each diamond costs **11 coins** ($10\text{ coins base} + 1\text{ coin exit fee}$).
  * Let $D$ be the number of diamonds requested.
  * Base cost: $C_{\text{base}} = D \times 10$.
  * Burned exit fee: $C_{\text{fee}} = D \times 1$.
  * Total debited from player: $C_{\text{total}} = D \times 11$.
  * The bank diamond reserve decrements by $D$.
  * The bank liability drops by $11 \times D$ coins, with $1 \times D$ coins burned forever (`ledger.totalTaxBurnedCoins += C_fee`).
* **UI Location**: Handled directly by the **Bank Teller** ([`teller_ui.ts`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/gameplay/teller_ui.ts)). The modal form displays:
  ```
  Diamonds to Withdraw: [Slider 1 - 64]
  Base Value: 100 coins (10 diamonds @ 10 coins/ea)
  Bank Cash-out Fee (10%): 10 coins
  Total Coins Required: 110 coins
  Remaining Balance: 390 coins
  ```

---

### Feature 2: 5% Market Sales Tax
* **Goal**: Deflationary sink on high-volume commercial trading between players.
* **Mechanism**:
  * On `buyLot(buyerAccountId, lotId)`:
  * Buyer pays full listing price: $\text{Buyer Coins} \mathrel{-}= \text{price}$.
  * Tax calculation: $\text{tax} = \lfloor \text{price} \times 0.05 \rfloor$.
  * Seller receives: $\text{Seller Pending} \mathrel{+}= (\text{price} - \text{tax})$.
  * Total burned: $\text{ledger.totalTaxBurnedCoins} \mathrel{+}= \text{tax}$.
  * Seller's `lifetimeSalesCoins` records gross sales for leaderboard rank integrity.
* **UI Location**: Physical Market Stalls ([`stall_ui.ts`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/gameplay/stall_ui.ts)).
  * Purchase form shows: `Price: 100 Coins (Includes 5% market sales tax. Seller receives 95 coins)`.

---

### Feature 3: Direct Player-to-Player Wire Transfer (`/pay` & Card)
* **Goal**: Instant, secure peer-to-peer payments without physical cash drops.
* **Commands**:
  * `/pay <player> <amount>` (Registered in [`chat_and_commands.ts`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/gameplay/chat_and_commands.ts)).
  * `!pay <player> <amount>` (Chat alias for console/mobile players).
* **Card GUI**:
  * Option on portable Bank Card ([`card_ui.ts`](file:///Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/gameplay/card_ui.ts)): "Wire Transfer" $\rightarrow$ Dropdown of online players $\rightarrow$ Amount slider/input.
* **Safety Guards**:
  * `amount > 0` and integer check (`Number.isSafeInteger`).
  * Self-transfers rejected (`senderId !== recipientId`).
  * Atomic two-account locker lock (`this.locker.withLocks(['acc:sender', 'acc:recipient'])`).
  * Action bar notification delivered immediately to recipient: `§a+50 coins from Steve§r`.

---

### Feature 4: Central Market Directory ("Yellow Pages")
* **Goal**: Connect buyers with sellers without breaking physical market foot traffic.
* **Mechanism**:
  * Read-only catalog querying all active listings across the 20 stalls.
  * Search filter by item name (e.g., "mending", "iron", "elytra") or browsing by category.
  * Displays:
    * `Item Name` & `Stack Count`
    * `Price (Coins)`
    * `Stall Number (#1 - #20)`
    * `Seller Name`
* **Access Points**:
  * **Bank Teller**: A new button on the Teller main menu: `§eMarket Directory\n§8Search all 20 stall listings`.
  * **Bank Card**: Accessible anywhere via the portable Bank Card.
  * **Strict Constraint**: Read-only directory. You cannot purchase remotely; you must walk to the physical stall chest to complete the trade.

---

### Feature 5: Offline Sales Receipts & Auto-Restock Buffer
* **Part A: Offline Sales Receipts**:
  * Store a rolling buffer of the last 5 completed sales on `AccountRecord.recentSales`:
    ```ts
    interface SaleReceipt {
      buyerName: string;
      itemDisplayName: string;
      count: number;
      grossCoins: number;
      taxCoins: number;
      netCoins: number;
      timestamp: number;
    }
    ```
  * When a player logs in or opens their Bank Card or Teller menu:
    `§a[Market] While you were away, Alex bought 16x Golden Carrot for 40 coins (Net: 38 coins).`
* **Part B: Upstairs Auto-Restock Buffer**:
  * Each stall 1–20 is mapped to dedicated upstairs double chests A, B, and C.
  * When a stall lot sells down to 0:
    1. System checks the stall's assigned upstairs double chest.
    2. Searches for an `ItemStack` matching the depleted lot's `itemTypeId` and components.
    3. If found, automatically pulls the stack into the stall's escrow slot and restores the lot count.
    4. Records an audit event: `RESTOCK_AUTO`.

---

## 3. How the Teller Fits Into This System

The **Bank Teller (`economy:teller`)** remains the anchor of the banking economy:

```mermaid
flowchart TD
    Player["Player"] -->|Right-Click| Teller["Bank Teller (economy:teller NPC)"]
    Player -->|Sneak + Use| Card["Bank Card (Portable Item)"]
    Player -->|Right-Click Block| Stall["Market Stall Block (#1 - #20)"]
    Player -->|Chat / Command| PayCommand["/pay <player> <amount>"]

    subgraph TellerServices ["Bank Teller Services"]
        Teller --> TD["Deposit Diamonds (1 dia = 10 coins)"]
        Teller --> TW["Withdraw Diamonds (11 coins = 1 dia [10% Exit Fee])"]
        Teller --> TC["Collect Pending Sales Earnings"]
        Teller --> TDir["Browse Market Directory ('Yellow Pages')"]
        Teller --> TRank["Wealth Leaderboard"]
        Teller --> TCard["Issue Bank Card"]
    end

    subgraph CardServices ["Portable Bank Card Services"]
        Card --> CBal["Check Balance & Pending Coins"]
        Card --> CPay["GUI Wire Transfer to Online Players"]
        Card --> CDir["Browse Market Directory ('Yellow Pages')"]
        Card --> CRec["View Recent Offline Sales Receipts"]
    end

    subgraph StallServices ["Market Stall Interactions"]
        Stall --> SBuy["Buy Lot (5% Market Tax Burned)"]
        Stall --> SList["Owner Lot Management & Escrow"]
        Stall -.->|Lot Depleted| Restock["Pull from Upstairs Double Chests A/B/C"]
    end
```

---

## 4. Verification & Testing Plan
* **Core Unit Tests** (`tests/core/`):
  * `withdraw()`: Asserts 11 coins debited per diamond, 1 coin burned, fails if balance < 11 coins.
  * `buyLot()`: Asserts seller pending gets $95\%$, burned gets $5\%$, gross credited to lifetime sales.
  * `transferCoins()`: Asserts atomic transfer, non-negative amounts, self-transfer denial, insufficient funds rollback.
* **Gameplay Integration Tests** (`tests/gameplay/`):
  * Mocking teller dialogue with the 10% fee breakdown.
  * Mocking market directory filtering with 20 stalls.
  * Mocking `/pay` command and chat alias with online players.
  * Mocking stall lot restock when upstairs double chest contains matching items.
