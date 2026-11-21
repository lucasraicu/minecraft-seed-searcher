# Rule Reconciliation — Final Unified Policies

Prepared: 2026-10-26
Workspace: `/Users/lucasraicu/Downloads/minecraft-seed-searcher`

This document details the active approved product rules and records retired historical contradictions across all economy, lottery, combat, and bank subsystems.

---

## 1. Currency & Fee Policy
- **Exchange Rate:** 1 diamond = 10 coins. Safe integers only. Max safe integer bounds enforced.
- **Withdrawal Fee:** 11 coins per diamond (10 coins diamond value + 1 coin withdrawal fee). Cashout floor is `floor(available / 11)`.
- **Sales Tax:** 5% gross sales tax with per-seller carry in range [0..19].
- **Fee Routing (Latest Rule):**
  - Sunday–Friday commercial fees and Daily ticket revenue route to the current Daily Lottery funding pool up to 100 coins.
  - Any excess above 100 coins replenishes the Royal Treasury (`royal:free`).
  - **No future fee burns:** Overflow is deposited into Treasury rather than burned.
  - **Saturday Commercial Fees:** Go 100% directly to the Royal Treasury.
  - **Historical Burns:** Past burns remain burned and are not spendable.
- **Retired Contradictions:**
  - *Retired:* "All non-ticket fees above 100 burn permanently." (Superseded by Treasury overflow replenishment).
  - *Retired:* "Saturday commercial fees burn if pot is 100." (Superseded by 100% Saturday Treasury allocation).

---

## 2. Daily Lottery
- **Ticket Price:** 5 coins per ticket.
- **Per-Account Limit:** Maximum **5 tickets per account per Chicago civil day** (resets at midnight America/Chicago).
- **Prize Funding:** Variable prize equal to current pot up to 100 coins (funded from fees and ticket sales).
- **Quorum Requirement:** At least 2 distinct buying accounts.
- **Draw Schedule:** Sunday through Friday at 22:00 America/Chicago.
- **Saturday:** No Daily draw and no Daily ticket sales.
- **Quorum Failure:** If fewer than 2 distinct buyers participate by 22:00, tickets and current funding carry over to the next eligible draw (22:00 Sunday). Never wiped at midnight or Saturday.
- **Receipts after 22:00:** Fund the subsequent active round.
- **Retired Contradictions:**
  - *Retired:* "Fixed 100 coin pot prerequisite before draw opens." (Superseded by variable prize up to 100).
  - *Retired:* "Max 2 tickets per round or per day." (Superseded by max 5/account/day).
  - *Retired:* "Daily draw 7 days a week." (Superseded by Sunday–Friday only; Saturday off).

---

## 3. Weekly Mega Lottery
- **Ticket Price:** 10 coins per ticket.
- **Per-Account Limit:** Maximum 3 tickets per account per weekly round.
- **Prize:** 200 coins reserved from Royal Treasury before ticket sales open.
- **Quorum Requirement:** At least 3 distinct buying accounts.
- **Sales Window:** Sunday 00:00 through Saturday 21:59:59 America/Chicago.
- **Draw Decision:** Saturday at 22:00 America/Chicago.
- **Quorum Met:** 1 winner drawn, 200 coin prize paid, ticket receipts transfer to Royal Treasury.
- **Quorum Failed:** Round cancelled. 100% full refund of all tickets to purchasers. 200 coin prize reserve released back to Royal Treasury. No postponement to next week; Sunday starts a clean round.
- **Retired Contradictions:**
  - *Retired:* "Mega pot carries over on quorum failure." (Superseded by cancel and 100% refund).

---

## 4. Daily Crown Auction
- **Schedule:** Bidding opens 00:00 America/Chicago.
- **Hard Close:** Exactly at **21:30 America/Chicago**.
- **No Anti-Sniping / Soft-Close Extensions:** Close is strictly deterministic at 21:30.
- **Settlement & Claim:** Occurs at **22:00 America/Chicago**. Winning bid transferred to Royal Treasury. Winner receives an item claim.
- **Catalog:** 24-day operator-configured catalog.
- **Item Delivery:** Controlled at the bank teller. Preflights inventory capacity, verifies native item, writes intent before custody.
- **Retired Contradictions:**
  - *Retired:* "5-minute anti-sniping soft close extension." (Superseded by hard 21:30 close).
  - *Retired:* "Immediate settlement at 21:30." (Superseded by settlement at 22:00).

---

## 5. Bounty Board & PvP Hunting
- **Pool Structure:** Per target, max 50 coins civic pool + max 50 coins player contributions = 100 coins max.
- **Contributions:** 10, 20, 30, 40, 50 coins with a 10% non-refundable posting fee.
- **Two Hunting Sessions:**
  - Session 1: Posting through 21:30 Chicago.
  - Nightly Grace: 21:30 to 00:00 (midnight) Chicago. Wilderness PvP disabled; tracking/payouts paused. Arena matches remain open.
  - Session 2: 00:00 to 21:30 Chicago next day.
  - Final Settlement: After Session 2 at 21:30. No Day 1 survivor payout.
- **Survival Payout:** Full remaining civic + 50% player pool to target; other 50% player pool refunded to posters.
- **Cancellation:** 4-hour lock from posting. After 4 hours, poster may cancel and receive 100% principal refund (fee retained).
- **Wilderness PvP Rules:**
  - Ordinary PvP is disabled everywhere in the wilderness.
  - Having a bounty does NOT make a player open season for anyone.
  - A hunter must explicitly **accept that target's bounty** (paying 2 coins).
  - Only the accepted hunter and the wanted target may engage in sanctioned combat.
  - The target may retaliate against the attacking hunter (10-second retaliation window).
  - Projectile attacks (arrows, tridents, potions) check owner entity (`damagingProjectile.owner`).
- **Hunt Acceptance & Compass:**
  - Accepting each target's hunt costs **2 coins** and automatically grants a dedicated target-bound hunting compass (`economy:bounty_compass`).
  - Hunters may track **multiple different wanted targets simultaneously**, paying 2 coins for each.
  - Compass is undroppable (`ItemLockMode.inventory`).
  - Compass is revoked and deleted on:
    1. Target bounty claimed by any hunter.
    2. Target bounty finally expired / settled.
    3. Hunter death (all of hunter's active hunting licenses revoked).
  - Compass remains through grace, but tracking is paused.
- **Death Attribution:**
  - Direct player kill: credits hunter immediately.
  - Fall / environmental death: credits hunter if valid hunter damage occurred within the last **10 seconds** in the same dimension.
  - Natural / PvE death with no valid hunter damage: resets target streak, civic funds return to Treasury, player principal stays through respawn and target's survival share is forfeited.
- **Counterkill (Turn the Tables):**
  - If wanted target kills the accepted hunter: heals +6 HP (clamped to max), transfers `min(5, hunter_coins)` once, revokes that hunter's license, preserves target bounty. Target does not gain wilderness streak.
- **Wilderness Streaks & Reset:**
  - Valid bounty kill increments streak by 1.
  - Victim losing a bounty fight resets to 0. Natural death resets to 0.
  - Arena fights NEVER increment or reset wilderness streaks.

---

## 6. Colosseum Arena
- **Modes:** 1v1 and 2v2.
- **Stake Tiers:** 5, 10, 25 coins per player.
- **House Cut:** 10% on decisive victory.
- **2v2 Solo Clutch:** If a teammate disconnects, the solo surviving winner receives the full 90% team purse. The disconnected player receives 0 coins and 0 positive Elo.
- **Timeout / Draw:** Matches exceeding 5 minutes (300,000 ms) or simultaneous KO resolve as DRAW: 100% stake refund, 0 fee, 0 Elo change.
- **Elo Math:** K=32, floor 500. Underdog and favorite arithmetic verified.
- **Equipment Wear:** Normal durability wear is permitted in arena. Knockout intercepts lethal damage without item loss.
- **Arena Isolation:** Arena matches continue through wilderness grace (21:30–midnight). Arena combat never affects wilderness bounties, streaks, or Slayer standings.

---

## 7. Bank Upgrades & Layout
- **Upstairs Layout:** 20 user-arranged player storage columns. Each column has 3 market double chests (162 slots) + 1 job double chest (54 slots) = 216 slots/column, 4,320 slots bank-wide.
- **Progression:**
  - 10 coins unlocks 5 active listings.
  - +10 coins upgrades to 10 active listings.
  - +20 coins upgrades to 20 active listings.
- **Special Requests:**
  - 1 free active request starter.
  - +10 coins upgrades to 5 active requests.
  - Max 50 active requests bank-wide.
- **Wallboards:**
  - Left entrance: Market Board (`economy:market_board`).
  - Right entrance: Wealth Board (`economy:wealth_board`).
  - Former ATM wall: Special Requests / Job Board (`economy:job_board`).
- **Tellers:** 5 teller entities. Teller menu provides deposits, withdrawals, card issuance, recovery vault, earnings collection, transfers, and Crown Auction. Leaderboard is on the wall, not the teller.

