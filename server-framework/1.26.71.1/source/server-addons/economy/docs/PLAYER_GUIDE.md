# Central Bank Economy - Player Guide

## Currency & Valuation
- Economy Currency: Coins.
- Fixed Peg: Exactly **1 Diamond = 10 Coins**.
- Backing: 100% virtual diamond reserve. No minting fees, transaction taxes, or passive interest.

## Central Bank Facilities
- **Teller NPC**:
  - **Deposit Diamonds**: Converts vanilla un-renamed `minecraft:diamond` items into coins (1 diamond -> 10 coins; minimum 1 diamond).
  - **Withdraw Diamonds**: Redeems coins for diamonds in multiples of 10. Balance remainder stays in account. Refuses transaction if inventory is full (no dropped items).
  - **Collect Sales Earnings**: Move pending sales into your available balance at the bank. Total wealth and rank stay the same.
  - **Issue Server Card**: Dispenses custom `economy:bank_card` (bounded cooldown).
- **Server Card (`economy:bank_card`)**:
  - Use the card to view available coins, pending sales, total wealth and active market listings read-only.
  - Select **Wealth Rankings** to compare total wealth with other players and see your rank.
  - Functional anywhere within the 2048x2048 Overworld region.
  - Does not support remote trading, deposits, or withdrawals. Contains no stored value; losing it incurs no financial risk.
- **Book of Advancements (`ba:advancements_book`)**:
  - A separate item opens the advancements screen. Sneak and use it for its progress/settings menu.
  - Craft it with a book in the center and four amethyst shards above, below, left, and right at a crafting table.
  - Mobile players get a use button while holding it.
- **Portable item protection**:
  - The server card, advancements book, and grave card/key cannot be dropped. You can rearrange them within your inventory.
  - These three access items stay with you on death instead of moving into a grave. They are excluded from the stall listing picker.
- **Coins display**:
  - Available coins and pending earnings appear separately above the hotbar and refresh every two seconds.
  - Border warnings, grave navigation, claim notices, voice captions, and stalker effects temporarily take priority over this display.
- **Grave card/key**:
  - Shows an unclaimed grave location, or **No unclaimed graves recorded. Your grave card is ready.** after the known graves are cleared.
  - Navigation records survive restarts and retain unloaded graves. Older graves are added when loaded; an unloaded legacy location is shown as unverified rather than empty.
- **Wealth Terminal & Displays**:
  - The bank enchanting-table terminal displays global leaderboard, total supply percentage, and active listings.
  - Floating lobby display shows top accounts and circulation (refreshed every 30 seconds).

## Player Market Stalls
- 20 custom barrel market interfaces are installed downstairs. Each stall has three dedicated double chests upstairs, managed by the server; players list stock through their stall menu. The upstairs storage room is staff-only.
- **Claiming a Stall**: Interact with an unclaimed shop container. Limit 1 stall per player by default.
- **Listing Items**:
  - Up to 20 active individual listings per stall.
  - Shulker boxes and bundles, including empty ones, are refused before removal. Their opaque contents are not yet qualified for safe transfer. This remains an explicit acceptance gap against the planned broad-item support.
  - Set lot price from 1 to 9,999 coins. Offered items move directly into secure bank escrow.
- **Purchasing**:
  - Browse stall catalog, inspect item metadata and enchantments, and confirm purchase.
  - Seller receives pending earnings immediately, even if offline. Visit the teller to collect them into available coins before spending. The leaderboard uses total wealth (available + pending), so collection does not change rank.
  - Buyer receives the real item; a proven undelivered remainder stays in physical recovery. An uncertain transfer is held for review.

## Team bases and standings

A solo player gets one protected Overworld base. Teams have up to four players and two shared bases. Each base can cover up to 75 × 75 blocks and extends upward from 35 blocks below the first corner. An entry notice shows the base and its owner. Joining can convert your existing claim to team property after you confirm. All current teammates can build and use chests at either base. Leaving ends that access.

Open **Teams → Weekly Standings** to compare personal and team wealth, weekly wilderness kills and all-time wilderness kills. Team wealth includes offline members. You keep your individual bank balance when you change teams.

## Lottery, auctions and bounties

Interact with the **Lottery & Auctions** host at the gazebo, or use the chiseled quartz service block. Choose the Daily or Saturday Mega lottery, review the cost and confirm. **My Entries & Rewards** shows your saved entries. Choose **Crown Auction** to review a server lot and bid. Outbid coins return to your account. Collect won items at a bank teller.

Interact with the lectern under **Bounties** to browse contracts, review the target, price and payout, and confirm a posting or acceptance. Read the terms shown for that specific contract.

## Commands
- `/economy:balance`: Displays available coins, pending earnings and total wealth privately.
- `/economy:leaderboard`: Publicly displays top 5 total-wealth balances and whispers your personal rank (rate-limited).
- `/economy:shop`: Opens stall browser and shop management.
- *Note on Chat Prefixes*: `!rich`, `!leaderboard`, `!bal`, `!balance`, `!bank`, and `!shop` are wired to the before-chat event, which is available on the qualified beta target. Actual client invocation remains to be tested. Bedrock `afterChat` cannot cancel messages.
