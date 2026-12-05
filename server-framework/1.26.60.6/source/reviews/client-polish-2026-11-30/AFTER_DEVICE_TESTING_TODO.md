# After device testing: to-do list

> **Status, December 2 (Claude Code):** many unchecked boxes below are implemented and tested in the requalified candidate (runs 170–194). See `RECONCILIATION_2026-12-02.md` for the per-item evidence and the remaining gaps, and `/CODEX_POST_PART1_HANDOFF.md` for what changed in Part 1 and what remains (phone session, final 18-pack pair, two-player checklist).

Short version of `PLAN.md` Part C, in build order. Each line links to its plan section
for details. The first iPhone round is complete. Two-player and post-change device checks remain open.

## 0. Decide before starting
- [x] Narrower native records approved. Remove a menu file from a native record only
      after C1 isolates presentation and adds an automated boundary check. Keep money,
      items, storage, death, protection and the shared inventory helper natively pinned.
- [x] Request-board freeze: not reproduced on retest 2026-12-01 (after server restarts).
      Watch only; reopen if it happens again. (C9.12)
- [x] Floating-text background: tested 2026-12-01. Default, 0%, 1% and 30% all show
      black on the iPhone; the phone ignores the setting. User accepts the black boxes.
- [x] Seller reviewed and approved the bundle flow below. (C9.8)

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

### Step 1 implementation and acceptance

Codex owns the changes and verification in the 1.26.60.6 source. Work on the local
candidate. Use the populated world for an arranged device check once the candidate is qualified.

1. **Inventory feedback (high).** Start at Grave Collect. After the form closes,
   revalidate the player, session, grave and contents on the next tick before transfer.
   Share the scheduling and refresh code across the Grave and Economy pack builds.
   Keep each existing transfer, financial commit and recovery journal together.
   Refresh only slots changed by that action, using their current contents. Never
   replay a transfer to trigger a redraw. Cover full inventory, disconnection, partial
   transfer, item metadata and a slot changed by another action. Verify exact counts
   and visible feedback within about one second on the phone. Check each menu-driven
   inventory writer against this entry point; event-driven recovery keeps its own timing.
2. **Shelf continuity (high).** Trace listing creation through the shelf coordinator
   and bank escrow. It currently recalls displayed originals before a financial action.
   Distinguish adding new stock from operations that actually need a displayed original.
   Keep the bank workspace lock, ownership checks and durable transfer evidence.
   Observe the first listing through every tick of adding the second. Also test a
   purchase racing refresh, an interrupted move, and exact stock after restore.
   The user confirmed that every hopper must stay hidden from players throughout
   the transfer. The temporary hopper above the public shelf was an isolated
   experiment. It is excluded from the candidate. Shelf continuity with a hidden
   mechanism still needs verification.
3. **Base-price checkout (medium).** Remove buyer and owner quantity-deal controls.
   Old active listings and restock templates must still load, reprice and refill.
   Apply base price per copy to new quotes, reject outstanding discounted quotes
   before debit and settle previously committed sales from their saved payment.
   The current native market fixture explicitly charges 38 for two 20-coin packs.
   Replace that assertion and its qualification key with proof of a 40-coin charge,
   the actual tax, exact delivery and replay. Preserve the historical receipts.
4. **Approved bundle screen design.** On **Choose items**, list eligible stacks with
   quantities. Let the seller select up to six, adjust counts and return to the same
   selection. **Set price** takes one whole-pack price and offers the existing pack
   name field with a suggested name. **Confirm** shows the exact contents and total.
   Back preserves the selection. Cancel leaves the items with the seller. Recheck
   ownership, slot identities, quantities and price before moving the first item.
5. **Crown Auction (medium to high, independent of shelves).** Wire admin start to
   the calendar engine, guard against restarting day one, and expose today's lot on
   the player route. Use a saved Chicago date for announcements and for each player's
   daily unlock. Save the 50-coin Treasury payment, fee source and peek entitlement in
   one transaction. Test two simultaneous opens, insufficient funds, restart, the
   Chicago date change and the last available lots. Verify operator and player views.

Run strict TypeScript and the existing Economy, compatibility and packaging suites.
Check native manifest inputs and size the combined capture and stopped-restore campaign
before requesting its separate run/time allowance. Phone redraw and two-player purchase
are physical acceptance checks.

## 2. Cheap fixes, one rebuild (C4)
- [ ] Audit leftovers: restock count window, delete restock templates, size-limit
      mismatch, fenced-admin treasury refill, death clock, bounty expiry code, stale
      metadata, duplicate structure files.
- [ ] Review follow-ups: grave lava → magma, shelf-busy wording, shelf timer, checklist
      additions.
- [ ] Fix the outdated "burned" comment in `fee_policy.ts` (with the fee tally, C6.16).

### Step 2 implementation and acceptance

Codex owns this batch in the local candidate. Begin with a busy-ledger regression
that prunes a completed sale before the next refill. Tie refill eligibility to
durable sale completion, including recovery after partial delivery. Deleting a
template must release its template slot, preserve its current listing and make
every unused buffer stack returnable to its owner. An interrupted transfer must
be resolved before deletion. Test ordinary and exact-item templates across restart.

Use the actual hold-payload limit for newly encoded registry fragments and
retain reads of previously valid records. Test multibyte text at the boundary.
Trace the automatic reserve through its existing protected source and financial
transaction. A fenced operator must stay fenced. Use the injected time for death
resolution and the same expiry code on both sides of the bounty error path.
Exercise the exact deadline and one tick on either side.

Resolve metadata against the selected manifests. Trace every duplicate structure
to its build and recovery consumers before consolidating. Preserve any required
release artifacts. Check the death-site lava behavior against the previous
implementation and the final device-check rows. Improve the shelf busy message
and take one player-list snapshot per refresh pass. Update the existing town
setup and member-role checklist. Storage and reserve fixes carry the highest
risk. The shelf timer, messages, metadata and checklist are independent.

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

### Step 3 design and acceptance

Codex will migrate player menus in small groups, starting with the teller and
the auction and lottery hosts, then market, standings, teams, arena and Land
Claim. Use the existing Economy and companion builders, stable action IDs,
and the native numeric and text controls. Teller actions fit on one scrolling
menu. The auction host will check access again when a player claims a saved
reward. Existing auctions, bids and reward IDs stay usable.

Keep financial, inventory, death and protection handlers in the native proof.
Only pure presentation modules with an automated import and call boundary may
leave a native record. Compare source and packaged menu coverage against the
existing inventory. Test member access, Back, closing a form, stale quotes,
repeated rewards and icons. Check icon paths against versioned client assets
and supply a verified fallback; display full names, prices and quantities in
the scrollable body when a short button is needed. Use the existing 28-character
button limit provisionally. Measure it on the phone during the final pass.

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
- [ ] Confirm the final Overworld centre is (−64, −64) and its 2,048-block span is covered exactly by the wall.
- [ ] If it passes: daily 05:00 surveyor and "Refresh map now"; mount the 64 maps once.
- [ ] Add live Overworld player dots and one label per published base. Solo bases show the owner’s display name and team bases show the team name. Verify movement, publication changes and frame boundaries in the final device session.

## 7. Last
- [ ] Land Claim lighter preview and better published-claims directory. (C4)
- [ ] Part B custom UI (after C1).

## Every step
- Group Economy changes so one native campaign covers several steps.
- Record physical acceptance cases as each change lands. Per the December 1 user decision, run the phone and two-player cases together on the final staged candidate.
- Update `CODEX_HANDOFF.md` after each milestone.

## Test-world housekeeping (any time)
- [x] TEMP label background test pack removed; world pack list restored.
- [ ] Add a second tester to the allowlist; make one tester a normal player.
- [x] Grave retest uses Survival and `keepinventory true`, as required by the Grave pack.
- [ ] Clean up `~/minecraft-native/1.26.60.6` backups (about 8 GB) when no longer needed.

## December 1 candidate checkpoint

The task boxes above include release and device acceptance. The local implementation and remaining checks are recorded separately below.

| Area | Working source and verified local evidence | Remaining acceptance |
|---|---|---|
| Markets and collections | Whole-pack price and six-stack review, quantity selection, base-price checkout, next-tick inventory feedback, restock history and template refunds. Auction host collects the player's winning lot. | Auction passed capture and restore (88–89). Complete the integrated market capture and restore, then verify the inventory redraw on a phone. |
| Physical stalls | Private picker, exact placed blocks, opening fee, race, rollback, foreclosure, preservation of paid storage and legacy operator-built shops. The isolated hidden shelf passed on two boots. Integrated shelf witnesses cover every sampled tick of a production append. | Stall and land passed 116–117. Shelf passed 92–93. Two players check the first item remains visible from both sides and see no public hopper. |
| Menus, profiles and guides | The shared builder covers all selected player action and confirm constructors. Profiles, four weekly awards, collection shortcuts, renamed Server Card, team controls, map-free base counts and first-join help are in source. | Measure native button text at the default phone scale, inspect icons and complete the package-level coverage comparison. |
| Teams, land and combat | Owner consent, grace and reclaim, leadership notices, tied tax-free weeks and fee shares, placeable Hunting Cache, one-minute counter window, protected departures and arena attendant. Ambiguous legacy houses stay out of title changes until ownership is verified. A renamed owner is recognized by their stable ID for logout protection. | Native grace and private reclaim passed 116–117. Licensed kill and stopped payout passed 96–97. Unsafe hunter logout and stopped reward passed 112/115. The actual cache chest still needs its integrated native pair. Verify both hunter and target logout paths with ordinary accounts. |
| Custom menus | Thirteen phone and thirteen tablet design screens. A disposable JSON UI prototype marks an action and a modal form. | Confirm the prototype coexists with VCMC and Advancements on both UI profiles before implementing the illustrated shopping grid or rolling out custom layouts. |
| Map wall | An opt-in fixture stages in a copy of the ordinary Economy pack. The offline native-format verifier requires the same unlocked map ID in the frame and chest, a white-to-red terrain patch and stable neighboring pixels on a stopped restore. | The two stopped worlds passed 109–110, including 16 changed pixels, 32 stable controls, identical mounted map identity and watchdog review. The simulated actor received three ordinary starter items. Finish surveyor isolation before scheduling the 64-tile route. View the changed frame on a client. |

### Proposed native campaign

The existing cap is 90 attempts. The ledger has charged 87 attempts and 5,200.81 of 6,000 seconds, with three unused retry attempts and 240 cleanup seconds reserved. This table proposes additional capacity. It does not amend the ledger.

| Work | Attempts | Maximum charged seconds |
|---|---:|---:|
| Refresh auction, bank, market, shelf, policy, arena formats, height and final release using the previous 22-phase sequence | 22 | 5,640 |
| Self-serve stall interruption/restore and Land Claim grace/reclaim in the same paired world | 2 | 510 |
| Dedicated hunter logout/restore, including remote Land Claim timing, if the expanded policy pair cannot cover it | 2 | 360 |
| Framed map capability baseline and refresh with two stopped backups | 2 | 360 |
| Two bounded retries at the largest per-run ceiling | 2 | 660 |
| Cleanup reserve | — | 240 |
| **Requested planning envelope** | **30** | **7,770** |

For that envelope the lifetime count ceiling would be 120, leaving the three existing reserve attempts available. A lifetime time cap of 13,000 seconds covers the 5,200.81 already used and the proposed envelope. The previous 22 successful phases consumed 1,395.42 seconds in practice. That measurement excludes today’s added fixtures and gives no completion-time guarantee. Match version-local vendor inputs before consuming any attempt. Run auction and bank qualification first, then scoped integrations, then the real 18-pack startup and stopped restore. Keep the current town on its paired world and packs through the campaign. Schedule the member phone and two-player round on the qualified build last.
