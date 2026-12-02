# After device testing: to-do list

Short version of `PLAN.md` Part C, in build order. Each line links to its plan section
for details. Status as of 2026-12-01: nothing below is built; device testing continues.

## 0. Decide before starting
- [ ] Approve **narrower native records** (menu wording/layout covered by unit tests,
      native checks only for money, items and saved data). Needed before step 3.
- [x] Request-board freeze: not reproduced on retest 2026-12-01 (after server restarts).
      Watch only; reopen if it happens again. (C9.12)
- [x] Floating-text background: tested 2026-12-01. Default, 0%, 1% and 30% all show
      black on the iPhone; the phone ignores the setting. User accepts the black boxes.
- [ ] Bundle pack redesign: review the proposed flow before it is built. (C9.8)

## 1. Fix what device testing found (C9)
- [ ] Client updates right away for every action: one shared helper applies inventory
      changes after the menu closes and refreshes the slots (grave, withdrawals,
      purchases, earnings, deliveries, listings, restock, rewards, cards, recovery,
      arena gear). Grave delay is the first case; no duplication found. (C9.9)
- [ ] Listing flicker: adding a listing never hides another. (C9.5)
- [ ] Remove quantity deals; existing listings keep their base price. (C9.7)
- [ ] Simplify bundle packs to choose items → one price → confirm. (C9.8)
- [ ] Crown Auction: admin "Start Crown Auction", players see only today's lot, daily
      announcement, 50-coin 3-day sneak peek. (C7)

## 2. Cheap fixes, one rebuild (C4)
- [ ] Audit leftovers: restock count window, delete restock templates, size-limit
      mismatch, fenced-admin treasury refill, death clock, bounty expiry code, stale
      metadata, duplicate structure files.
- [ ] Review follow-ups: grave lava → magma, shelf-busy wording, shelf timer, checklist
      additions.
- [ ] Fix the outdated "burned" comment in `fee_policy.ts` (with the fee tally, C6.16).

## 3. Menus (C1 together with the C9 menu fixes)
- [ ] Move ~97 player screens onto the shared menu builder.
- [ ] No hidden text: measured per-line limit on the phone, wrap long names, test fails
      over-long labels. (C9.11)
- [ ] An icon on every button, listing and item; automated check against the real
      game textures (diamond helmet missing today); generic fallback. (C9.4)
- [ ] Listing details (price, per-item price, quantity) always fully visible. (C9.6)
- [ ] Teller: every action on one scrolling screen, most-used first; no "More
      services". (C9.1)
- [ ] Short, plain rules and times at the lottery and auction NPCs. (C9.2)
- [ ] Crown Auction bidding and rewards at the auction NPC, not the teller. (C9.3)

## 4. New screens (C2, C3)
- [ ] Player and team profiles (`!profile`, tap a name in any standings list). (C2)
- [ ] "Ready to collect" list and a one-time "Start here" guide. (C3)

## 5. Gameplay and rules (C5, C6, C4 combat, C8)
- [ ] Self-serve stalls: pick a spot, server builds the stall, 10 coins at build. (C5)
- [ ] Teams and land rules 1–15: solo house grace and reclaim, owner/officer bases,
      14-day takeover, notices and expiry, card buttons and `!help`, clearer join/leave,
      application safety, base privacy, menu retry, all four awards, text pass,
      claim id migration, "Server Card" rename. (C6)
- [ ] Hunting Cache item: owner/officer collects, single chest inside own base,
      per player 32 arrows, 32 beef, 8 cobwebs, 2 golden apples, 1 shield, 1 Swiftness,
      1 Fire Resistance. (C6.12)
- [ ] Wealth prize: tax-free following week + 10% of the won week's fees (no tickets),
      split equally; weekly fee tally by source. (C6.16)
- [ ] Turn the Tables in v2: 1 minute after the hunter's last hit, countdowns for both,
      up to 5 coins + heal, hunter logout counts, Bounties button on the card. (C4)
- [ ] Colosseum attendant NPC at the entrance. (C8)

## 6. Map wall (C10)
- [ ] Feasibility spike: test player from our pack, framed map updates, watchdog-safe.
- [ ] If it passes: daily 05:00 surveyor and "Refresh map now"; mount the 64 maps once.

## 7. Last
- [ ] Land Claim lighter preview and better published-claims directory. (C4)
- [ ] Part B custom UI (after C1).

## Every step
- Group Economy changes so one native campaign covers several steps.
- Re-run device checks for each change on the phone.
- Update `CODEX_HANDOFF.md` after each milestone.

## Test-world housekeeping (any time)
- [x] TEMP label background test pack removed; world pack list restored.
- [ ] Add a second tester to the allowlist; make one tester a normal player.
- [ ] For grave tests: Survival and `keepinventory false`.
- [ ] Clean up `~/minecraft-native/1.26.60.6` backups (about 8 GB) when no longer needed.
