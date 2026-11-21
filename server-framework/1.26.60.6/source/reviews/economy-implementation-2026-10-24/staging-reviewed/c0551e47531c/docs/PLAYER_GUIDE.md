# Central Bank Economy - Player Guide

## Currency & Valuation
- Economy Currency: Coins.
- Fixed Peg: Exactly **1 Diamond = 10 Coins**.
- Backing: 100% virtual diamond reserve. No minting fees, transaction taxes, or passive interest.

## Central Bank Facilities
- **Teller NPC**:
  - **Deposit Diamonds**: Converts vanilla un-renamed `minecraft:diamond` items into coins (1 diamond -> 10 coins; minimum 1 diamond).
  - **Withdraw Diamonds**: Redeems coins for diamonds in multiples of 10. Balance remainder stays in account. Refuses transaction if inventory is full (no dropped items).
  - **Issue Bank Card**: Dispenses custom `economy:bank_card` (bounded cooldown).
- **Bank Card (`economy:bank_card`)**:
  - Use the card to view your coin balance and active market listings read-only.
  - Functional anywhere within the 2048x2048 Overworld region.
  - Does not support remote trading, deposits, or withdrawals. Contains no stored value; losing it incurs no financial risk.
- **Wealth Terminal & Displays**:
  - Lectern/terminal displays global leaderboard, total supply percentage, and active listings.
  - Floating lobby display shows top accounts and circulation (refreshed every 30 seconds).

## Player Market Stalls
- Pre-registered wall chests inside Central Bank (5 layout-matched stalls currently available; 69 candidate slots pending layout review).
- **Claiming a Stall**: Interact with an unclaimed stall sign. Limit 1 stall per player by default.
- **Listing Items**:
  - Up to 10 active listings per stall.
  - Set lot price from 1 to 9,999 coins. Offered items move directly into secure bank escrow.
- **Purchasing**:
  - Browse stall catalog, inspect item metadata and enchantments, and confirm purchase.
  - Seller receives coins immediately, even if offline. Buyer receives item directly. Full inventory triggers safe quarantine delivery.

## Commands
- `/balance` (or `/bal`): Displays your current coin balance and diamond equivalent privately.
- `/leaderboard` (or `/rich`): Publicly displays top 5 balances and whispers your personal rank (rate-limited).
- `/shop`: Opens stall browser and shop management.
- *Note on Chat Prefixes*: `!` aliases are conditional on `beforeChatSend` engine availability. Bedrock `afterChat` cannot cancel messages.
