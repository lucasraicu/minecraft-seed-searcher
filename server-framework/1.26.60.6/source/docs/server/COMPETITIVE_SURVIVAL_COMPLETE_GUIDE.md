> Approved capacity update (2026-10-29): support 40 numbered upstairs bays (160 double chests: 120 Market + 40 Requests) and 40 downstairs storefront positions. Preserve the original 20 bays and their ownership, goods and paid tiers; append 20 new bays. The user places and tests the downstairs units gradually. **Keep all five waiting chairs and ten armrests.** The chair-removal layout is deferred; crowd acceptance with chairs retained remains pending. Source capacity is implemented; current-source native and client qualification is still required. Older 20-unit descriptions below document the original design and are superseded by this capacity decision.

# Competitive survival: complete player and operator guide

## Current candidate changes · December 1

New weekly Wealth Crown results split a Treasury-backed share of eligible fees among winners and grant their frozen winning members a tax-free market week. Earlier saved Merchant Charters keep their capped rebate. New Wilderness Crown caches are collected as one item by a current winning team officer and placed in that team’s base by a current member. Each winning roster member adds 32 arrows, 32 cooked beef, 8 cobwebs, 2 golden apples, a shield and two ordinary three-minute potions (Swiftness and Fire Resistance). Existing loose-item cache awards retain their original terms. Crown Auction winners collect their specific auction lot at the gazebo. A seller can open a stall at the teller and choose its position. Packs have one price for all contents and new sales use base pricing. These changes are local pending native and device qualification. The dated sections below describe earlier releases and design decisions.

Consolidated 2026-10-28. This brings together the teams, wilderness, arena, economy, evening events, weekly prizes, hunting cache and player-stall discussions.

**Status:** implementation approved on 2026-10-28; features remain unavailable until source/native/client acceptance. This version-local guide incorporates the confirmed decisions in [the approved implementation plan](../../reviews/competitive-survival-2026-10-28/PLAN.md). On October 28, 2026, the user confirmed: “This all sounds good. I agree with ur defaults.” This accepts the defaults in the preceding decision list, including the Wealth Charter, completed cache, individual recognition, roster safeguards, safety rules and stall options. Existing contracts, goods, balances and recovery obligations must survive implementation. Section 19 identifies parameters for which no exact default was offered; approval does not invent those values. Runtime implementation, native qualification and deployment retain their applicable project gates.

## 1. The server experience

Keep a survival world with three connected competitive activities: wilderness rivalry, arena competition and trading/wealth. Teams add a shared identity and two weekly standings across those activities. A team has at most **four players**. Independent players remain part of the survival world and can fight in eligible wilderness, trade and enter arenas.

A solo player can claim **one protected Overworld base**. A team can claim **two bases total**, including a one-person team. Each footprint can be up to **75 × 75 blocks** (5,625 columns). Choose two opposite corners. Protection starts 35 blocks below the first corner and extends upward. Entering a base displays its name and owner.

All current teammates can build and use chests at either team base. The join screen asks before converting personal land to team property. If the combined claims would exceed two, the player can resolve the extra land and try again. Leaving or being removed ends access immediately. The bases stay with the team. Close an open base container before changing membership, and release any remaining team bases before disbanding. Bank accounts, inventories and player stalls stay personal.

Use **Teams** in player-facing menus. Implement the roster in our addon, using Vertex only as a behavioral/menu reference. Do not install a second authoritative roster. Support creation, browse, invitations, applications, owner/officer/member roles and private chat, without team-home teleport or shared funds.

## 2. Wilderness combat and safe areas

| Situation | Planned behavior |
| --- | --- |
| Open wilderness, independent players or different teams | Ordinary PvP allowed during combat hours; no bounty purchase required to fight |
| Members of the same team | No friendly fire in ordinary wilderness |
| Spawn, civic services and protected solo or team bases | Safe from incoming and outgoing player combat |
| Accepted opposing arena roles | Consent allows teammate duels/opposition; arena match teams control friendliness |
| Wilderness from 10 PM to midnight Chicago | Peace; no wilderness player combat |

**Approved base rule:** a bounty or Rampage never turns someone's protected base into a combat zone. Bounties create an incentive to hunt outside safety; they do not buy raiding rights.

Protection must work both ways: no shooting from a safe claim into the wilderness, projectile/effect loopholes or attacks into protected recovery areas. Reaching a safe area does not transfer ownership of anybody's items or erase already-recorded recovery obligations. Combat-tag teleports and the exact interaction with safe logout need consistent implementation across addons.

Wilderness deaths follow the server's qualified grave/recovery rules. Killing someone does not grant their bank coins, claim access or owner-only grave contents. Peace and the respawn shield are not blanket protection from mobs, lava or falls.

## 3. Anti-farming and anti-harassment

Two protections are selected:

1. **Thirty-second respawn shield.** After an actual wilderness respawn, player damage is blocked. Deliberately attacking a legal opponent ends the shield before combat can occur; nobody can attack while retaining immunity.
2. **One credited kill per attacking team/victim per rolling hour.** After a team's first credited kill against Alex, none of its four members can gain another eligible kill/streak reward against Alex for sixty minutes. Independents use their own account. Relogging or switching teams must not reset the restriction, and repeat kills do not extend the timer.

The hourly rule restricts credit, not ordinary legal damage. An uncredited wilderness death still resets the victim's personal streak. It does not remove points the victim's team already earned. Another team can still be eligible against that victim; the victim's team can earn an eligible revenge kill.

Both sides need clear feedback: `Respawn shield: 18s — ends if you attack`, `No kill credit against Alex: 42m remaining`, and a short credited/uncredited death notice to the involved teams. Use nearby/targeted status and team menus, not a global target marker or location broadcast. Keep notices readable, private where appropriate and rate-limited.

The five-minute last-killer-team damage restriction is **not selected**. Retain an enforceable rule against sustained spawn/grave/base-exit camping intended to deny recovery. Arranged kills, same-team kills, test deaths and duplicate callbacks do not earn rewards. Scoring limits supplement moderation; they do not make repeated harassment harmless.

## 4. Personal streaks, Rampage and Ascension

All **eligible wilderness kills** advance the killer's personal streak and applicable powers, whether or not a player-posted bounty exists. Arena kills never do. Ordinary eligible deaths reset the victim's personal streak, while weekly team points remain earned.

| Milestone/outcome | Selected new amount |
| --- | ---: |
| Rampage civic bounty at the five-kill milestone | **25 coins** |
| Accepted eligible hunter defeats that Rampage target | **25 civic coins**, plus any separately claimable player-funded bounty |
| Huntee survives the complete funded Rampage episode | **50 server-funded coins total**: double the 25-coin civic bounty |
| Ascension base at the ten-kill milestone | **100 coins** |

The survival award is **50 total, not 25 plus 50**. Crossing 10 PM, midnight or logging back in does not complete survival or generate another civic award. Survive the full disclosed funded episode without a terminating event. Player-funded contributions and their separate survival/forfeiture rules must not be silently folded into the civic amount.

For new cycles, reserve at most **150 server-funded coins**: 100 for Ascension and 50 for the maximum Rampage outcome. Hunter victory and death release only genuinely unused commitments. Existing funded cycles promised under older amounts retain their original entitlements.

**Approved early-Ascension default:** keep the existing sweep model: 100 base plus the actually held 25 civic and up to 50 qualifying private contributions, up to 175 at that moment. Do not also pay an uncompleted 50-coin survival award. A player who first completes survival can receive 50, then later the 100 Ascension base. Preserve existing private-contribution survivor-share/forfeiture terms unless a specific amendment is approved; reconcile them with the new death/persistence rules before coding rather than inventing a new percentage.

There is no generic new coin payment for every death. Eligible kills offer personal progression, weekly team credit and any legitimately accepted bounty claim. Paid acceptance remains separate from funded personal-cycle enrollment.

## 5. Bounties: why post one, who gets paid and duration

A player posts a bounty to attract hunters toward a rival, interrupt a dangerous streak or add value to a Rampage hunt. The player supplies the principal and pays the existing posting fee. Posting a bounty never steals the target's bank balance or overrides protection.

**Ordinary bounty acceptance remains two coins per target.** It provides the accepted claim entitlement and target-bound tracking compass. A hunter must accept before the qualifying kill; no automatic two-coin charge after a death. Existing free/automatic Rampage tracking enrollment remains a separate exception, not a free replacement for ordinary bounty acceptance.

If an unaccepted player legally kills the target, eligible wilderness/streak/team credit still applies, the victim's streak resets, and the killer receives **no bounty money**. The player-posted bounty remains through respawn with its principal, disclosed expiry and valid tracking rights. No fresh posting fee, automatic refund or extended deadline. Civic Rampage funding has its own death/termination rules; preserving private principal does not promise a civic survival reward after death.

**Approved carry-over default:** keep two scheduled hunting sessions, using the shared 10 PM cutoff. A Monday 5 PM posting has its first closing Monday 10 PM, resumes after peace at midnight, and expires Tuesday 10 PM. A new posting at or after the 9:45 PM hunt pause receives two future sessions: a Monday 9:45 PM or 10:30 PM posting has its first closing Tuesday and final expiry Wednesday. Contributions posted later retain their own expiry rather than renewing older contributions. Existing contracts retain their recorded deadline. Keep the existing four-hour cancellation lock unless separately amended.

These are scheduled sessions, not a 48-hour active-play stopwatch. The 9:45 PM hunt pause and nightly peace do not repeatedly add time or mint another reward. Display the actual Chicago expiry date/time. During9:45–10 PM, an otherwise legal ordinary wilderness death still resets the victim's personal streak and terminates civic Rampage survival; private bounty principal persists and no paused bounty claim pays. Eligible ordinary kill credit still follows the shared hourly cap. New contributions forfeit their survival share on death to an unaccepted killer. Their principal and original deadline remain for a legitimate accepted claim; unclaimed principal refunds fully at expiry. Existing contributions retain their recorded version. Posting fees remain spent. Boundary/death ordering requires verification.

## 6. Shared evening schedule — America/Chicago

Use Chicago civil time, including daylight-saving changes; do not hard-code one UTC offset.

| Time | Event |
| --- | --- |
| **9:45 PM** | Fifteen-minute warning. **Pause bounty/Rampage hunting and tracking.** Ordinary wilderness PvP is not yet in general peace. Auction and eligible lottery entries remain open. |
| **9:55 PM** | Five-minute popup: make your way to the center. Hunts remain paused; this is not the financial cutoff. |
| **10 PM** | Shared cutoff. Start general wilderness peace, close relevant auction/lottery entries and settle due results. On Saturday, freeze both team standings **before any result payouts**. |
| **Immediately after cutoff** | Persist results and issue due auction/lottery/bounty payouts; on Saturday also issue both weekly team awards. Processing can span ticks, but eligibility is fixed at cutoff. |
| **10 PM–midnight** | General wilderness peace. Preserve unfinished episodes, licenses, private principal and personal streak state. Qualified arenas follow their separate rules. |
| **Midnight** | Resume unfinished, unexpired bounty/Rampage hunting under the same episode and funding. No duplicate fee, compass, Phoenix charge or civic award. |

There is **no 5 PM center popup**. Center attendance is an invitation, not a requirement for an otherwise valid automatic payout. A draft had incorrectly removed the 9:45 hunt pause; this consolidated guide follows the user's explicit pause instruction. A hunt pause is not player immunity before 10 PM: warning-interval deaths end personal streak/civic survival, private bounty principal persists, and paused claims do not pay. This approved default requires coherent source/native qualification.

## 7. Teams and the two Saturday crowns

Open **Teams → Weekly Standings** to see verified wealth and eligible wilderness kills for each player and team. The two counts show this competition week and all time. Recorded historical points stay with the team that earned them. Eligible kills earned by a fifth distinct scorer in a week still count toward lifetime totals. The weekly team competition uses the first four eligible scorers.

Each Saturday at **10 PM**, alongside Mega Lottery, award **one prize per category**, not daily team payouts.

| Category | Score |
| --- | --- |
| **Wealth Crown** | Sum of members' current verified coin wealth at cutoff, including offline members |
| **Wilderness Crown** | Cumulative eligible wilderness kills credited to that team during that competition week |

Current verified wealth includes available coins, pending sales earnings and members' own-funded Special Request reward holds, counted once. It is not lifetime sales, physical diamonds, builds or the Treasury. General auction/arena/bounty escrow is not automatically included; changing that metric needs explicit ownership classification and bank-display parity.

Weekly kills are **not the sum of current personal streaks**. Death and Ascension do not subtract earned team points. Points stay with the team that earned them; changing membership does not import historical kills. Snapshot both rankings and the same roster before Mega winnings, auction refunds, bounty payments or team prizes can change balances.

The competition week is Sunday midnight through Saturday 10 PM Chicago. Close/reset only the weekly competition counter; preserve historical results, current wealth, personal items and applicable personal streaks. Cosmetic titles last until the next result. Use existing boards, screens, player labels and team menus; add no banner items or decorative structures. The same team may win both categories.

Approved roster defaults: one-person teams may compete; initial recruitment uses invitations/applications; switching teams has a 24-hour cooldown; changes are blocked during combat, arena participation or conflicting hunts; and a team has at most four distinct weekly kill scorers, so kicking/recruiting does not recycle scoring slots. Earned points stay with the original team. Independent players remain eligible for personal standings. No positive weekly kill score means no Wilderness Crown. Every tied winning team receives the full category prize: its own 20-coin Charter budget and/or complete hunting cache. Skip Wealth Crown at zero wealth. Roster changes also lock Saturday 21:45–24:00 Chicago. The first full competition starts the next Sunday 00:00 after launch. A missed Saturday cutoff settles once from verified persisted pre-cutoff history before new transactions; unverifiable history holds for review, and empty offline weeks do not fabricate awards. No eligible kill credit between a leaver and former teammates for 24 hours; warn before departure and retain notices for offline members.

Weekly tangible crown prizes are TEAM awards. No additional weekly individual wealth/kill cash or cache is added. Individuals still receive their existing personal progression and any funded Rampage/Ascension entitlement. Approved weekly personal **Top Merchant** (current verified wealth) and **Top Hunter** (that week's eligible wilderness kills) recognition includes independent players, through temporary labels and leaderboard history only. Both personal results use the same Saturday pre-payout cutoff and authoritative metrics as the corresponding team category, not current streaks or generic Vertex kills. A zero eligible kill score earns no Top Hunter title. All tied individuals receive the corresponding cosmetic title; zero wealth earns no Top Merchant title. No additional cash/material prizes.

Approved presentation: short team tag plus at most one chosen earned title above the character, with all awards in profile/standings and civic winner boards. Preserve WANTED/shield/combat information using one composed identity renderer. No automatic skin replacement, cape or armor reward is added. Members in the winning Saturday snapshot keep their earned title until the next cutoff, even if they later leave; new recruits do not inherit the old award. Title ownership does not grant access to former teammates' goods or multiply the team prize. Native rendering/readability remains to qualify.

## 8. Weekly prizes and the hunting cache

**Approved Wealth prize:** Merchant Champion title plus a Merchant's Charter that rebates half of actual market sales tax during the following week, capped at **20 coins across the entire team**. It is not 20 per member or an automatic 20-coin grant. At 200 coins in sales with 10 tax, the rebate is 5. No sales means no rebate. It requires a real reserved coin budget and expires at the next weekly result. No permanent combat advantage or broad fee exemption is added. Beneficiaries are the winning snapshot members, including later leavers; later recruits do not inherit rebates. Each seller receives half of their own actual tax, with fractional carry and a shared 20-coin team cap. If all tied Charters cannot be fully reserved, hold all of them while preserving titles. Use the normal Saturday-to-Saturday period, without retroactive rebates or a rolling delayed period.

**Wilderness selected direction:** Wilderness Champion title and **one shared hunting cache** for the winning team:

| Item | Whole team cache | Equal share for four |
| --- | ---: | ---: |
| Ordinary arrows | 256 | 64 |
| Cooked beef | 128 | 32 |
| Plain, unenchanted shields | 4 | 1 |
| Ordinary Swiftness I potions, 3 minutes | 4 | 1 |
| Ordinary Fire Resistance potions, 3 minutes | 4 | 1 |
| Cobwebs | 16 | 4 |

No golden carrots or wind charges. Pearls belong in the auction: **Ender Cache contains 32 pearls**, represented as two native 16-pearl stacks in the current upgraded framework. The user accepts 16 cobwebs as the cache replacement and ordinary three-minute potions, not splash/lingering or stronger variants. Exact native potion metadata/effects must match the manifest. Cobweb use must obey claims and anti-camping rules.

Award the cache directly as a fixed server-provided material prize. **Do not deduct 100 coins** from the bank, Treasury or team; the earlier procurement budget is withdrawn. There is no accompanying cash grant. Explicit prize-item creation does not authorize copying players' escrowed shop goods or creating unbacked coins.

The table is one team award, not four copies; a solo winning team receives that same single category award. Deliver through a once-per-week/team claim with a recorded manifest and observed inventory/recovery handling. A designated recipient/leader collects the team entitlement; other members cannot claim another copy. Do not assume the whole cache fits a vanilla bundle, create a ground chest or blindly repeat uncertain deliveries. The winning snapshot leader collects or designates another snapshot member. An operator may reassign to a recorded winner for an absent leader/disbanding, recording the reason. Claims never expire; uncertain deliveries never replay. Native potion identity remains a qualification gate. No free ordinary bounty contracts/compasses are included.

## 9. Treasury backing, taxes and existing fees

Retain **one real diamond backing ten coins**. Use audited automatic refills from a designated staff diamond reserve and actual existing fee income. The addon performs refills; it must not depend on an assistant being online. No automatic creative diamonds, synthetic unlimited coins or borrowing customer escrow.

The historical initial Treasury target is **12,800 coins backed by 1,280 diamonds**, not proof that those reserves exist today. Twenty-five simultaneous new 150-coin cycles require 3,750 reserved coins, plus offline cycles, refunds and other promises. Held funds are commitments, not all immediate spending; repeated cycles still consume finite reserves.

Reserve promised cash before issuing an entitlement. If staff stock cannot fund a **new** cash cycle, clearly mark that cycle non-cash while PvP, statistics, personal progression and nonmonetary powers continue. Already-funded rewards remain guaranteed. Reconnecting must not create another entitlement; funding status cannot be silently rewritten mid-cycle. Staff registers and stocks one dedicated protected diamond chest. When free Treasury falls below 1,000 coins, consume only enough whole diamonds to reach 5,000–5,009 free coins, at most 500 diamonds per operation and limited by verified stock. Reserve commitments remain separate. Alert immediately on shortage, then at most once per 30 minutes; there is no separate daily quota. On the first eligible kill decide the new personal cycle: reserve 150 coins or mark it non-cash. Reconnect or later hunt acceptance never changes that decision silently.

| Service | Existing value to retain |
| --- | --- |
| Market sales tax | 5%, deducted from seller proceeds with existing rounding carry |
| Withdrawal | 10-coin base plus 1-coin fee: 11 total |
| Bounty posting fee | 10% under existing rules |
| Ordinary bounty acceptance | 2 coins per target |
| Stall capacity | 10 to open five slots; another 10 for ten; another 20 for twenty |
| Special Requests | One active free; upgrade to five for 10 coins |
| Daily Lottery | 5 per ticket; existing five-per-account/day limit and two-player quorum; existing funded prize rules, up to 100 |
| Saturday Mega | 10 per ticket; existing three-per-account/week limit, three-player quorum and funded 200-coin prize |
| Ranked arena | Existing 5/10/25 stake options and 10% fee |
| Casual queued arena / FFA | Free, no ELO |

At the gazebo, interact with the **Lottery & Auctions** host or the chiseled quartz service block. **Daily Lottery** and **Saturday Mega Lottery** show the entry price, draw and ticket limits before you confirm. **Crown Auction** shows your available coins, current bid and minimum next bid. **My Entries & Rewards** shows purchased tickets and items awaiting collection. Collect won auction items at a bank teller. Player stalls continue to sell at posted prices.

Daily Lottery is Sunday–Friday; Mega is Saturday. Do not manufacture a payout when quorum/backing rules are unmet. Existing taxes do not create an ordinary player debt account or overdraft: fractional tax carry is rounding state, not interest-bearing debt. Treasury shortfalls are a separate funding problem.

## 10. Arena: three separate modes

| Mode | Formats | Payment and ranking |
| --- | --- | --- |
| Ranked | Queued 1v1 / 2v2 | Paid, ELO and ranked leaderboard |
| Casual queued | Queued 1v1 / 2v2 | Free, no ELO/ranked record |
| Casual drop-in | Free-for-all practice | Free, no ELO/ranked record |

**Every mode is excluded from personal wilderness streaks and individual/team wilderness kill counts.** Social teammates may fight when they explicitly accept opposing arena roles. Same-side 2v2 partners remain allies; admitted FFA players consent to all other admitted players as opponents.

All formats use native actual-death combat with normal gold hearts, armor, healing and Totems. Ranked retains stakes/ELO; casual and FFA have neither stakes nor ELO. All use the existing grave/XP/entrance-return and personal-spawn-restoration recovery contract. Actual deaths use normal native respawn health/food. Voluntary casual/FFA safe exits restore recorded entry health/hunger while preserving armor wear and consumed items. Never deliberately kill on leaving. Immediate casual withdrawal removes participation before deferred safe teleport; 1v1 opponent wins, a 2v2 teammate continues alone. Disconnect/boundary exit preserves safe-return recovery without a wilderness departure punishment. Eliminated/withdrawn players cannot re-enter the same match. Unknown admission snapshots or outside combat obligations refuse admission. Arena deaths return players just outside the schematic’s entryway, adjusted automatically for its placement and rotation. No selected respawn block or new marker is needed. Restore the saved personal spawn after arena recovery; an eliminated player remains out of that round.

All modes use the one existing arena and one exclusive reservation. FFA requires explicit Join Practice consent at its registered entrance; admit 2–8 players, start a 30-second countdown at two, allow joins until ACTIVE and then lock the roster. End at one survivor or five minutes; timeout/zero survivors has no winner, and fewer than two before start means no fight. Spectators may use potions in casual modes but do not become fighters or earn awards. Native actual-death/recovery capability must be proved for every format. Eliminate only on confirmed native death; surviving Totems are not elimination. Raw lethality prediction and artificial health floors/buffers are not used.

Ranked also permits harmful and beneficial spectator potions, under the explicit implementation amendment. Block direct spectator attacks both ways, preserve protected countdowns, and grant spectators no participant, score or payout rights. Effect provenance is not an admission or release gate.

Survey eight safe starts inside the existing arena. Do not construct a separate FFA arena or move the existing structure automatically.

## 11. Physical player stalls and linking

Use the supplied reference: **one upright barrel-looking counter with one shelf directly on top**, no extra backing posts or bulky frame. Place **ten units on the left and ten on the right** when entering the bank, with shelf fronts facing inward toward the center aisle. Preserve information panels, teller/chair access, stairs and walking routes. Use birch shelves with owner labels above. User manually places 10 units on each side; Codex supplies the operator link tool and builds 20 numbered upstairs bays of four adjacent double chests. Teller/card commissioning is independent of placing all downstairs fixtures. Exact fit and relocation require a reviewed survey.

You can place the fixtures once a bounded setup path exists. The counter is our custom `economy:market_stall`; shelves and upstairs double chests are ordinary native blocks. Normal barrels do not automatically become registered stalls. A proposed operator setup tool links counter, shelf and stable stall ID to the existing storage column. Current bank protection blocks ordinary manual placement/breaking even for OPs, so controlled renovation support is required first.

Use a compact owner label **above the shelf**, the accepted default. Read actual owner names from account records, including offline owners. Show `Available Stall` when unclaimed. Exact material, label height/visibility and row spacing need an in-game preview.

The shelf and barrel open the **same shop**. Upstairs holds genuine sale stock and restock reserves. This is software linking, not redstone synchronization or duplicated stock. Each shelf displays **three samples at once**, regardless of listing capacity.

## 12. Stall tiers and visible locked features

| Capacity | Additional cost | Total opening/upgrades | Benefit |
| --- | ---: | ---: | --- |
| Five listings | 10 | 10 | Normal listings, manual three-sample display, existing automatic restocking |
| Ten listings | 10 | 20 | Unlock automatic shelf-item rotation |
| Twenty listings | 20 | 40 | Keep rotation; unlock mixed-item pack listings and quantity-discount controls |

There is no one-slot starting tier. Presets and the detailed sales dashboard are removed from the proposed benefits. Basic restocking is not moved behind an upgrade. Basic sales history/low-stock alerts, categories, featured listings and a shared directory/favorites remain optional ideas, not committed feature scope.

Locked features remain visible. Selecting one explains the benefit, required tier and remaining cost, then routes to confirmed upgrade purchasing. A five-slot owner needs 30 more coins to reach twenty; a ten-slot owner needs 20. No immediate charge merely for tapping a locked feature. Features not built/qualified must say Planned/Unavailable rather than implying an upgrade activates them today.

## 13. Owner menus, display samples and rotation

An owner taps their shelf or counter to open management. Another player gets the buyer catalog. Existing Server Card access rules continue; team membership grants no shop-management rights. The owner menu includes listings/repricing/delisting, new item listing, restocking, shop name, capacity upgrades and closure/returns. Add Manage Display, read-only customer preview and the appropriate locked/unlocked feature entries.

Through Manage Display, choose left/center/right samples from **real inventory items** and confirm their deposit. Samples remain owned and returnable, separate from goods for sale. Replacing a sample returns the original through supported recovery. Owners do not directly swap protected shelf contents. A rare item with no spare can be sold via its menu preview without creating a duplicate for decoration.

At ten slots, optional rotation cycles through an owner-supplied sample collection on the accepted **sixty-second interval**. Pin-two/rotate-third remains a possible later mode, not committed launch scope. Every additional sample needs protected real custody, not fictional icons copied from listed stock or Special Requests overflow. The upgraded pool is nine real samples: three displayed and six retained in protected DISPLAY custody within six reserved native market-column slots. Five-slot displays stay at three. Reserve capacity before accepting samples; never evict sale/restock goods or use request slots. All three samples need not be filled for the shop to function.

## 14. Automatic restocking

Restocking lists another identical sale batch after a purchase, using goods the owner already deposited through the menu. It does not craft items, generate stock or pull from base chests.

Example: list 64 arrows for 20 coins and deposit 128 extra arrows. A buyer purchases the listed 64; the shop safely lists the next 64 at the same price. After another sale, the final reserve batch can list. When reserves run out, stop restocking and report the actual stock state.

Restock identity includes exact supported item metadata, quantity and seller-set price. The replenished listing occupies its existing capacity position, not an extra listing slot. Display samples never become sale stock automatically. Multi-item packs need the new complete-component implementation; existing single-item restocking is not proof that pack checkout already works.

## 15. Pack listings and quantity discounts

A pack is **one listing with several item components and one whole-pack price**. No physical bundle, shulker or custom pack item is required. The buyer receives the actual loose items. The seller supplies every component and confirms the complete contents/price.

Example: Hunting Pack = 64 arrows + 16 cooked beef + one plain shield, priced at 20 coins. It uses one listing slot. Supply three complete packs with 192 arrows, 48 beef and three shields, plus separate display samples if desired. A missing shield means no additional complete pack can be sold, even if other components remain.

Quantity discounts are owner-controlled and optional, unlocked at **twenty listing slots**. **Approved scope:** several copies of the same exact listing within one purchase, whether an ordinary item lot or a pack. No automatic discount across different packs, every shop listing, different sellers or historical purchases.

| Example quantity | Whole purchase total | Saving versus base price |
| --- | ---: | ---: |
| One Hunting Pack | 20 | 0 |
| Two identical Hunting Packs | 38 | 2 |
| Three identical Hunting Packs | 54 | 6 |

These are example seller prices, not official item valuations. Show exact multiplied contents and total before payment. Apply normal market tax to the actual discounted payment. Reserve complete stock, check inventory space and handle interrupted deliveries through recorded recovery; never charge intentionally for half a pack or duplicate components after a retry. A pack has at most six component entries, each at most its actual native maximum stack size; repeated same-item entries are allowed. Allow at most three seller-defined discount offers and 16 identical listing copies per checkout, further bounded by complete stock and actual inventory capacity.

## 16. Buyer screens: catalog, separate details, confirmation

**Separate detail screens are selected.** No inline accordion is part of the chosen initial layout. Recommend five compact listings per page, adjusted after phone/iPad checks. Each entry shows one representative item icon, a readable name, quantity/component-type summary and whole price.

```text
Alex's Trail Supplies — Page 1/4

[Arrow icon] Hunting Pack
             3 item types · 20 coins per pack
[Stone icon] Stone
             64 blocks · 4 coins total

[Previous] [Next] [Close]
```

Tap a listing to open its own detail screen:

```text
Hunting Pack — Contents per pack

[Arrow icon]  Arrows ×64
[Beef icon]   Cooked Beef ×16
[Shield icon] Shield ×1

3 complete packs available
[Quantity: 1 pack — Change]
Total: 20 coins

[Quantity offers]
[Review purchase — 20 coins]
[Back to listings]
```

These are conceptual wireframes, not native screenshots. Use real item textures with names/counts, and a readable fallback for unavailable icons. Native ActionFormData supports one optional icon per button, so each component can have an icon row; selecting it can reveal metadata. Exact potion effects, enchantments and durability cannot be inferred from an icon. Do not conceal purchase-critical properties behind optional flavor text.

Back returns to the same catalog page/filter. Optional quantity offers get their own focused view. Choosing two packs updates the full contents to 128 arrows, 32 beef and two shields, at 38 coins. The final confirmation states every component/quantity, pack count, charged total, current balance and resulting balance. Browsing never buys. Refresh changed/sold-out listings rather than silently changing the price under an open menu.

Keep owner controls out of buyer screens. No crowded display of twenty expanded packs, long lore, discount tables and private restock balances. Verify touch/controller navigation, large UI settings and actual phone/iPad layout before treating the design as accepted rendering.

## 17. Ordinary-player access and a complete purchase example

Buyers and owners do not need OP or bank-claim membership. Under current access rules, each carries their own activated Server Card in inventory/offhand; activation/replacement is free at the teller. A buyer needs sufficient available coins but no stall/storage column. Anyone can see physical samples; cardless menu browsing is not an assumed feature.

Alex pays 10 coins to open a five-listing stall, names it, deposits one display arrow and lists 64 sale arrows for an illustrative 20 coins. Alex deposits 128 reserve arrows through Restock. Total supplied arrows: **193** = one sample + 64 listed + 128 reserve.

Jordan carries an activated card and has 50 available coins. Jordan taps either fixture, opens the arrow details, reviews the full lot and confirms 20 coins. After verified delivery, Jordan has 64 arrows and 30 coins; Alex receives 19 pending sales coins and one coin is normal sales tax. The sample remains displayed. Safe restocking leaves one sample + 64 listed + 64 reserve = 129 arrows. Alex collects pending earnings through the teller when needed for spending.

No upstairs access, item copying or extra shelf fee is needed. If capacity, stock, access or bank state changes, show the real reason and use safe refresh/recovery. An uncertain native write is not a reason to hand out another copy.

## 18. Upstairs storage and operator responsibilities

There are **twenty player columns**, each with three market double chests and one separate Special Requests double chest: **60 market pairs plus 20 request pairs**. Each market column has 162 native slots; requests have 54 separate slots. The first confirmed stall or request service allocates a column, and the other service reuses it. Card activation or buying alone does not allocate a column.

The market chests are system-managed custody, not a fixed manual convention of A=active/B=buffer/C=spares. Do not reorganize goods by chest, mix personal supplies into them or use request storage for shelf rotation. Downstairs samples add their own tracked custody; they do not replace upstairs storage or grant owners direct chest access.

The existing `economy:bank_storage_double_chest` is an OP maintenance **linking tool**, not a special placed chest. Initial registration checks an already-placed empty native pair. Reuse commissioned storage bindings; do not empty/rebuild live customer stock just to add shelves or relocate counter fixtures.

OP container inspection does not make manual edits safe while trading is open. Genuine repair requires scoped maintenance, paired world/packs/ledger backup, reviewed changes and reconciliation. Ownership changes/closure must return samples and stock to the rightful old owner or their recovery entitlement. Missing blocks/restarts must not create new items or reset balances/columns.

## 19. Confirmed decisions and rollout

The following decision register supersedes older design notes. No gameplay question remains; coordinates, staff stock, safe capabilities and client acceptance are explicit commissioning inputs.


1. Build teams inside our addon; use Vertex as a reference for behavior and menu flow. Do not install a second authoritative roster. Implement original code.
2. Remove the counter-kill coin transfer, special six-HP (three-heart) heal and automatic hunter-license revocation. Use normal kill rules; accepted hunt rights remain subject to their ordinary expiry/settlement. Preserve the existing 3/5/7 streak powers, including Phoenix; these remain separate from the removed counter-kill bonus, are suppressed in arenas and continue during non-cash cycles.
3. Staff registers and stocks one dedicated protected diamond reserve chest in-game. Refill below 1,000 free Treasury coins toward 5,000 free coins. Every ten newly funded coins requires one real diamond; reserved commitments are separate. Alert operators immediately on shortage and no more than once per 30 minutes while it persists.
4. Cache collector is the leader in the Saturday winning snapshot. They may designate another snapshot member. An operator can reassign to a recorded winner for missing leader/disbanding, with a recorded reason. Cache claims never expire; never replay uncertain deliveries.
5. Charter beneficiaries are the winning snapshot members, including subsequent leavers; later recruits do not inherit it. Each seller receives rebates on their own actual tax; the winning team's shared cap remains 20 coins.
6. **Supersedes guide tie rule:** each tied winning team receives the FULL category prize, not a divided budget. Every Wealth winner needs its own 20-coin reserve; every Wilderness winner gets its own complete cache. No random remainder allocation is needed.
7. All tied individuals receive the corresponding cosmetic title. Skip Wealth Crown/Top Merchant at zero wealth; preserve no Wilderness Crown/Top Hunter at zero eligible kills.
8. Additional roster lock is Saturday 21:45–24:00 Chicago only. Joins, leaves, kicks and leadership changes must complete before 21:45. Standings freeze at 22:00. The first competition starts the next Sunday 00:00 after launch; subsequent weeks follow the guide.
9. A missed Saturday cutoff settles once at startup from verified persisted pre-cutoff state before new transactions. Unverifiable history holds the result for review. Never use later balances to invent historical standings or fabricate an award for an empty offline week.
10. No kill credit between a leaver and their former teammates for 24 hours. Show the departing player a warning before confirmation and notify the remaining team; retain the notice in team UI for offline members. Legal damage and victim streak reset remain separate from credit.
11. Upgraded display rotation pool: nine real samples total, including three displayed and six retained. Fixed five-slot displays remain three. Rotation interval remains the approved 60 seconds.
12. Mixed packs: maximum six component entries, with exact supported item metadata and quantity.
13. Maximum three seller-defined quantity-discount offers per listing and 16 identical listing copies per checkout, further limited by complete stock and actual inventory capacity.
14. Decide new personal-cycle funding on the first eligible wilderness kill: reserve 150 coins or mark that cycle non-cash. Neither later hunt acceptance nor reconnect silently changes this decision.
15. Wilderness PvP, peace, team safety, shield and eligible-credit rules apply in Overworld, Nether and End; applicable claims/civic protections remain safe.

16. A target's death to an unaccepted killer forfeits the survival share of existing private bounty contributions. Principal/deadline remain intact for a legitimate accepted claim; unclaimed principal refunds fully to the posters at expiry. Posting fees remain spent. Preserve existing promises under their recorded version; subsequent new contributions must track their own survival terms from posting.
17. Refill only enough whole diamonds to reach 5,000–5,009 free coins, at most 500 diamonds per operation, limited by verified stock. No separate daily quota; the finite staff chest is the consumption limit.
18. If all tied Wealth Charters cannot be fully funded, retain every winner's title and hold all those Charters until their full combined backing is reserved. Never fund winners by processing order or silently reduce their 20-coin budgets.
19. Each pack component entry holds at most one native stack (its actual item-specific maximum). Repeated same-item entries are allowed within the six-entry total.
20. FFA admission requires explicit Join Practice confirmation at its registered entrance. Nearby players/spectators are not admitted by proximity.
21. User states they will keep staff funding available. Retain the guide's normal Saturday-to-Saturday Charter period; do not add a separate rolling seven-day delayed-award system. If verified backing is unexpectedly absent, the previously selected hold-for-funding behavior remains; do not mint unbacked rebates or claim the chest is stocked without checking. No retroactive pre-activation rebate is promised by this plan.
22. Quitting after verified arrival inside a protected base is safe from the combat-logout penalty, even before the prior ten-second combat tag expires. Preserve already-recorded death/custody/financial recovery obligations; a stale last-known position is not proof of safe arrival.
23. FFA admits at most eight players and allows spectator potions, matching the selected crowd-enabled casual direction. Spectators still do not become admitted fighters, earn awards, or gain permission for ordinary direct attacks.
24. **Superseded by decision34.** Native tests rejected the original no-death casual knockout mechanism.
25. FFA Leave Practice permits immediate safe exit even during combat, returning to the registered safe entrance. It must remove participation and block further arena damage before the deferred teleport; no intentional death or wilderness combat-log penalty for this supported exit. An eliminated/withdrawn participant cannot re-enter that same round; later rounds require fresh consent and available capacity.

26. All ranked 1v1/2v2, casual 1v1/2v2 and FFA use the **same existing arena**, with one exclusive active match/round. No separate FFA construction. This supersedes the guide’s separate-practice-area recommendation.
27. FFA starts a 30-second admission countdown once at least two players join; accept up to eight during countdown, then lock the roster when fighting begins. End when one fighter remains or after five minutes. At timeout, surviving fighters exit safely with no declared winner. Knockouts, withdrawals, boundary exits and disconnects stay out until that round ends. If fewer than two remain before start, do not start a fight; zero remaining active fighters means no winner.
28. Voluntary casual/FFA exits restore recorded admission health/hunger while preserving wear/consumption. Actual combat death uses normal respawn values under decision34. Reject invalid snapshots and outside combat obligations.
29. Casual queued withdrawal is immediate and safe. In 1v1 the remaining opponent wins; in 2v2 the remaining teammate continues alone. No death or monetary penalty; no re-entry into that match. Disconnect/boundary exit removes participation and preserves safe-return recovery rather than applying a wilderness departure punishment.
30. Use birch shelves directly above the barrel-looking counters, with owner labels above. Preserve the simple two-block shape and inward-facing ten-left/ten-right arrangement.
31. Show weekly winners through existing civic boards/screens, player labels and team menus. No additional decorative structures or collectible banner items in this release.
32. Bank setup responsibilities follow the incorporated plan: Codex builds 20 grouped/numbered/labeled upstairs bays; the user manually places 20 downstairs units; the operator links each to its stable numbered bay. Teller activation does not wait for those 20 units.


33. Ranked also permits spectator potions. Preserve direct-attack protection and countdown safety; spectators receive no participation or award rights. Exhaust solutions for real shelf custody and safe casual knockouts before proposing alternatives.
34. User explicitly approved actual deaths for casual1v1/2v2 and FFA, preserving gold hearts/armor/healing/Totems and ranked-style recovery without casual stakes/fee/ELO. Keep safe voluntary exits, disconnect/boundary withdrawal, no same-round re-entry and all selected shared-arena rules. Actual death uses normal respawn health/food; voluntary safe exit retains entry-health restoration.

Implementation follows the eight ordered phases of the approved plan. Preserve every existing balance, item, promise, claim and recovery obligation. Qualification and the paired deployment remain required; installed behavior is not established by approval or documentation.

## Supporting design and source notes

- [Teams, combat, funding, arena and implementation architecture](FACTIONS_AND_ARENA_INTRODUCTION_GUIDE.md).
- [Detailed shelf storefront, storage, permissions and recovery guide](SHELF_STOREFRONT_GUIDE.md).
- [Supplied Vertex Teams package findings, individual recognition and remaining decisions](VERTEX_TEAMS_PACKAGE_REVIEW.md).
- [Official shelf overview](https://www.minecraft.net/en-us/updates/copper-age-drop): three simultaneous display slots.
- [Microsoft ActionFormData API](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server-ui/actionformdata?view=minecraft-bedrock-stable): native form buttons and item-texture icons.

Source basis includes the existing economy stall UI/access rules, restock and storage-column contracts, verified wealth snapshot, bounty/streak services, Chicago event helpers, arena lifecycle and claim-protection bridges. Their legacy production behavior must not be confused with newly selected behavior described here.
