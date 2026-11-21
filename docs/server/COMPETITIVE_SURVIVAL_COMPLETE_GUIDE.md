# Competitive survival: complete player and operator guide

Consolidated 2026-10-28. This brings together the teams, wilderness, arena, economy, evening events, weekly prizes, hunting cache and player-stall discussions.

October 29 setup amendment: the [candidate operator guide](../../server-framework/1.26.60.6/source/reviews/competitive-survival-2026-10-28/SETUP_USABILITY_OPERATOR_GUIDE.md) covers grounded placement, saved-arena moves, private labels, the Admin Tool, gazebo services, listing-backed shelves and the final map workflow. Its [implementation status](../../server-framework/1.26.60.6/source/reviews/competitive-survival-2026-10-28/SETUP_USABILITY_IMPLEMENTATION_STATUS.md) distinguishes source changes, native evidence, installation and device acceptance.

**Status:** approved product defaults, not a claim that all features are installed. On October 28, 2026, the user confirmed: “This all sounds good. I agree with ur defaults.” This accepts the defaults in the preceding decision list, including the Wealth Charter, completed cache, individual recognition, roster safeguards, safety rules and stall options. Existing contracts, goods, balances and recovery obligations must survive implementation. Section 19 identifies parameters for which no exact default was offered; approval does not invent those values. Runtime implementation, native qualification and deployment retain their applicable project gates.

## 1. The server experience

Keep a survival world with three connected competitive activities: wilderness rivalry, arena competition and trading/wealth. Teams add a shared identity and two weekly standings across those activities. A team has at most **four players**. Independent players remain part of the survival world and can fight in eligible wilderness, trade and enter arenas.

These are social/competitive teams, not a territory-conquest system. Members keep separate bases, personal claims, inventories and bank accounts. Joining a team grants no automatic building permission, chest access, teleport, shared bank or control over another member's property. Owners can separately use normal claim trust. Team departure must not silently rewrite independently granted claim permissions.

Use **Teams** in player-facing menus. The user has now supplied `Vertex Teams v1.0.2.mcaddon`; its readable source was inspected without installation/execution. It provides creation/browse/invites/applications, owner/officer/member roles, private chat and configurable team size/home availability. It is a possible social-roster provider, not an installed or proven dependency. Its default20members, enabled team-home teleport, team-controlled friendly fire, broad kill counter and member-count-first leaderboard conflict with our defaults. No public cross-addon bridge or overhead-title implementation was found in this package. Our addon must remain authoritative for money, claims, eligible kills, crowns and arena exceptions, with one consistent roster/identity boundary. Check integration/permission/compatibility before choosing it; otherwise implement the required roster directly. No shared team-home teleport is part of this plan. See the [actual package review and decision list](VERTEX_TEAMS_PACKAGE_REVIEW.md).

## 2. Wilderness combat and safe areas

| Situation | Planned behavior |
| --- | --- |
| Open wilderness, independent players or different teams | Ordinary PvP allowed during combat hours; no bounty purchase required to fight |
| Members of the same team | No friendly fire in ordinary wilderness |
| Spawn, civic services and protected personal base claims | Safe from incoming and outgoing player combat |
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

**Approved carry-over default:** keep two scheduled hunting sessions, using the shared 10 PM cutoff. A Monday 5 PM posting has its first closing Monday 10 PM, resumes after peace at midnight, and expires Tuesday 10 PM. A Monday 10:30 PM posting waits through peace, with first closing Tuesday and final expiry Wednesday. Contributions posted later retain their own expiry rather than renewing older contributions. Keep the existing four-hour cancellation lock unless separately amended.

These are scheduled sessions, not a 48-hour active-play stopwatch. The 9:45 PM hunt pause and nightly peace do not repeatedly add time or mint another reward. Display the actual Chicago expiry date/time. During9:45–10 PM, an otherwise legal ordinary wilderness death still resets the victim's personal streak and terminates civic Rampage survival; private bounty principal persists and no paused bounty claim pays. Eligible ordinary kill credit still follows the shared hourly cap. The exact posting boundary and these death/accounting transitions need tests before release.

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

Each Saturday at **10 PM**, alongside Mega Lottery, award **one prize per category**, not daily team payouts.

| Category | Score |
| --- | --- |
| **Wealth Crown** | Sum of members' current verified coin wealth at cutoff, including offline members |
| **Wilderness Crown** | Cumulative eligible wilderness kills credited to that team during that competition week |

Current verified wealth includes available coins, pending sales earnings and members' own-funded Special Request reward holds, counted once. It is not lifetime sales, physical diamonds, builds or the Treasury. General auction/arena/bounty escrow is not automatically included; changing that metric needs explicit ownership classification and bank-display parity.

Weekly kills are **not the sum of current personal streaks**. Death and Ascension do not subtract earned team points. Points stay with the team that earned them; changing membership does not import historical kills. Snapshot both rankings and the same roster before Mega winnings, auction refunds, bounty payments or team prizes can change balances.

The competition week is Sunday midnight through Saturday 10 PM Chicago. Close/reset only the weekly competition counter; preserve historical results, current wealth, personal items and applicable personal streaks. Titles and banners last until the next result. The same team may win both categories.

Approved roster defaults: one-person teams may compete; initial recruitment uses invitations/applications; switching teams has a 24-hour cooldown; changes are blocked during combat, arena participation or conflicting hunts; and a team has at most four distinct weekly kill scorers, so kicking/recruiting does not recycle scoring slots. Earned points stay with the original team. Independent players remain eligible for personal standings. No positive weekly kill score means no Wilderness Crown. Exact tie handling shares one fixed category prize budget rather than duplicating full awards; allocation/rounding of indivisible items remains to specify. The separate 9:45 PM–midnight roster lock, first partial week and offline/missed-cutoff settlement were not assigned final defaults and must be specified before launch.

Weekly tangible crown prizes are TEAM awards. No additional weekly individual wealth/kill cash or cache is added. Individuals still receive their existing personal progression and any funded Rampage/Ascension entitlement. Approved weekly personal **Top Merchant** (current verified wealth) and **Top Hunter** (that week's eligible wilderness kills) recognition includes independent players, through temporary labels and leaderboard history only. Both personal results use the same Saturday pre-payout cutoff and authoritative metrics as the corresponding team category, not current streaks or generic Vertex kills. A zero eligible kill score earns no Top Hunter title. Individual tie presentation still needs a fixed rule, without creating cash/material prizes.

Approved presentation: short team tag plus at most one chosen earned title above the character, with all awards in profile/standings and civic winner boards. Preserve WANTED/shield/combat information using one composed identity renderer. No automatic skin replacement, cape or armor reward is added. Members in the winning Saturday snapshot keep their earned title until the next cutoff, even if they later leave; new recruits do not inherit the old award. Title ownership does not grant access to former teammates' goods or multiply the team prize. Native rendering/readability remains to qualify.

## 8. Weekly prizes and the hunting cache

**Approved Wealth prize:** Merchant Champion title/banner plus a Merchant's Charter that rebates half of actual market sales tax during the following week, capped at **20 coins across the entire team**. It is not 20 per member or an automatic 20-coin grant. At 200 coins in sales with 10 tax, the rebate is 5. No sales means no rebate. It requires a real reserved coin budget and expires at the next weekly result. No permanent combat advantage or broad fee exemption is added. The rebate recipient roster/transition rules must be bound explicitly to the recorded award, not inferred from who currently wears a title.

**Wilderness selected direction:** Wilderness Champion title/banner and **one shared hunting cache** for the winning team:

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

The table is one team award, not four copies; a solo winning team receives that same single category award. Deliver through a once-per-week/team claim with a recorded manifest and observed inventory/recovery handling. A designated recipient/leader collects the team entitlement; other members cannot claim another copy. Do not assume the whole cache fits a vanilla bundle, create a ground chest or blindly repeat uncertain deliveries. The exact designation/fallback process, claim deadline and native potion proof remain to specify. No free ordinary bounty contracts/compasses are included.

## 9. Treasury backing, taxes and existing fees

Retain **one real diamond backing ten coins**. Use audited automatic refills from a designated staff diamond reserve and actual existing fee income. The addon performs refills; it must not depend on an assistant being online. No automatic creative diamonds, synthetic unlimited coins or borrowing customer escrow.

The historical initial Treasury target is **12,800 coins backed by 1,280 diamonds**, not proof that those reserves exist today. Twenty-five simultaneous new 150-coin cycles require 3,750 reserved coins, plus offline cycles, refunds and other promises. Held funds are commitments, not all immediate spending; repeated cycles still consume finite reserves.

Reserve promised cash before issuing an entitlement. If staff stock cannot fund a **new** cash cycle, clearly mark that cycle non-cash while PvP, statistics, personal progression and nonmonetary powers continue. Already-funded rewards remain guaranteed. Reconnecting must not create another entitlement; funding status cannot be silently rewritten mid-cycle. Choose the actual reserve location, refill thresholds/caps and low-stock alerts before deployment.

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

Daily Lottery is Sunday–Friday; Mega is Saturday. Do not manufacture a payout when quorum/backing rules are unmet. Existing taxes do not create an ordinary player debt account or overdraft: fractional tax carry is rounding state, not interest-bearing debt. Treasury shortfalls are a separate funding problem.

## 10. Arena: three separate modes

| Mode | Formats | Payment and ranking |
| --- | --- | --- |
| Ranked | Queued 1v1 / 2v2 | Paid, ELO and ranked leaderboard |
| Casual queued | Queued 1v1 / 2v2 | Free, no ELO/ranked record |
| Casual drop-in | Free-for-all practice | Free, no ELO/ranked record |

**Every mode is excluded from personal wilderness streaks and individual/team wilderness kill counts.** Social teammates may fight when they explicitly accept opposing arena roles. Same-side 2v2 partners remain allies; admitted FFA players consent to all other admitted players as opponents.

Preserve the existing actual-death, gear-wear, grave, XP, entrance/home-spawn, elimination and restart/recovery contracts. Free does not bypass those safeguards or become a fake zero-value paid wager. Outsiders, spectators and eliminated players do not become valid combatants by standing near a pit.

Ranked should isolate fighters from harmful **and beneficial** spectator effects. This needs genuine source/native proof, including lingering potions, projectiles, dispensers and effects originating outside the gallery. Do not promise an easy universal toggle or remove legitimate fighter consumables. If isolation is incomplete, keep the new ranked mode gated rather than silently rating influenced matches. Existing crowd-enabled casual spectator behavior remains separate unless deliberately changed.

Use a separately registered practice area for drop-in FFA so it does not monopolize the queued-match pit. This is a layout recommendation, not permission to place another structure automatically.

## 11. Physical player stalls and linking

Use the supplied reference: **one upright barrel-looking counter with one shelf directly on top**, no extra backing posts or bulky frame. Place **ten units on the left and ten on the right** when entering the bank, with shelf fronts facing inward toward the center aisle. Preserve information panels, teller/chair access, stairs and walking routes. Current stall geometry is mixed; exact fit and relocation need a survey, not assumed coordinates.

The counter is our custom `economy:market_stall`; shelves and upstairs double chests are ordinary native blocks. Normal barrels do not automatically become registered stalls. The operator linking tool binds the counter, shelf and stable stall ID to the existing storage column. The October 29 deployed policy permits actual Operators to place and break blocks; ordinary players remain protected. Physical editing alone does not register a fixture or grant service/storage access.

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

An owner taps their shelf or counter to open management. Another player gets the buyer catalog. Existing Bank Card access rules continue; team membership grants no shop-management rights. The owner menu includes listings/repricing/delisting, new item listing, restocking, shop name, capacity upgrades and closure/returns. Add Manage Display, read-only customer preview and the appropriate locked/unlocked feature entries.

Through Manage Display, choose left/center/right samples from **real inventory items** and confirm their deposit. Samples remain owned and returnable, separate from goods for sale. Replacing a sample returns the original through supported recovery. Owners do not directly swap protected shelf contents. A rare item with no spare can be sold via its menu preview without creating a duplicate for decoration.

At ten slots, optional rotation cycles through an owner-supplied sample collection on the accepted **sixty-second interval**. Pin-two/rotate-third remains a possible later mode, not committed launch scope. Every additional sample needs protected real custody, not fictional icons copied from listed stock or Special Requests overflow. Pool capacity and native storage implementation still need exact bounds. All three samples need not be filled for the shop to function.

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

These are example seller prices, not official item valuations. Show exact multiplied contents and total before payment. Apply normal market tax to the actual discounted payment. Reserve complete stock, check inventory space and handle interrupted deliveries through recorded recovery; never charge intentionally for half a pack or duplicate components after a retry. Pack component limits, discount-tier count/quantity bounds and detailed stock mechanics still need implementation parameters; the feature tier and same-listing scope are settled.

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

Buyers and owners do not need OP or bank-claim membership. Under current access rules, each carries their own activated Bank Card in inventory/offhand; activation/replacement is free at the teller. A buyer needs sufficient available coins but no stall/storage column. Anyone can see physical samples; cardless menu browsing is not an assumed feature.

Alex pays 10 coins to open a five-listing stall, names it, deposits one display arrow and lists 64 sale arrows for an illustrative 20 coins. Alex deposits 128 reserve arrows through Restock. Total supplied arrows: **193** = one sample + 64 listed + 128 reserve.

Jordan carries an activated card and has 50 available coins. Jordan taps either fixture, opens the arrow details, reviews the full lot and confirms 20 coins. After verified delivery, Jordan has 64 arrows and 30 coins; Alex receives 19 pending sales coins and one coin is normal sales tax. The sample remains displayed. Safe restocking leaves one sample + 64 listed + 64 reserve = 129 arrows. Alex collects pending earnings through the teller when needed for spending.

No upstairs access, item copying or extra shelf fee is needed. If capacity, stock, access or bank state changes, show the real reason and use safe refresh/recovery. An uncertain native write is not a reason to hand out another copy.

## 18. Upstairs storage and operator responsibilities

There are **twenty player columns**, each with three market double chests and one separate Special Requests double chest: **60 market pairs plus 20 request pairs**. Each market column has 162 native slots; requests have 54 separate slots. The first confirmed stall or request service allocates a column, and the other service reuses it. Card activation or buying alone does not allocate a column.

The market chests are system-managed custody, not a fixed manual convention of A=active/B=buffer/C=spares. Do not reorganize goods by chest, mix personal supplies into them or use request storage for shelf rotation. Downstairs samples add their own tracked custody; they do not replace upstairs storage or grant owners direct chest access.

The existing `economy:bank_storage_double_chest` is an OP maintenance **linking tool**, not a special placed chest. Initial registration checks an already-placed empty native pair. Reuse commissioned storage bindings; do not empty/rebuild live customer stock just to add shelves or relocate counter fixtures.

OP container inspection does not make manual edits safe while trading is open. Genuine repair requires scoped maintenance, paired world/packs/ledger backup, reviewed changes and reconciliation. Ownership changes/closure must return samples and stock to the rightful old owner or their recovery entitlement. Missing blocks/restarts must not create new items or reset balances/columns.

## 19. Approved defaults, remaining parameters and rollout

The user accepts the preceding default recommendations: protected bases never lose protection to bounties/Rampage; two-session carry-over; warning-period ordinary deaths end personal streak/civic survival without paying paused claims; existing early-Ascension sweep; 20-coin TEAM-capped tax rebate; 16 cobwebs and three-minute ordinary cache potions; individual cosmetic weekly recognition; snapshot-recipient titles; solo teams; invite/application recruitment; 24-hour switching cooldown and four distinct weekly scorers; one fixed prize budget for ties; designated team-prize collection; above-shelf owner names; 60-second rotation; and twenty-slot same-listing quantity discounts. These are selected design decisions, not questions to repeat.

No exact value was offered for the following parameters, so they remain explicitly unassigned rather than being invented by blanket approval:

| Parameter | Work still required |
| --- | --- |
| Staff diamond reserve | Real location/identity, verified stock and numeric refill trigger/target/caps/alert thresholds |
| Prize claims | Exact claim deadline, recipient designation/fallback, disbanded-team/missing-leader handling and Wealth Charter recipient transitions |
| Ties and cutoff recovery | Allocation/rounding of one fixed category budget and indivisible cache items, individual-title ties, zero-wealth ties, first partial week and missed-cutoff behavior |
| Roster boundary details | Whether the separate 9:45 PM–midnight roster-change lock applies; any former-teammate scoring exclusion beyond the accepted safeguards |
| Item/storage bounds | Rotation pool capacity, pack component count, discount-tier/quantity limits and physical storage qualification |
| Source/native reconciliation | Exact versioned private-bounty survival/forfeiture terms and warning-boundary posting/death order; maintain existing promises |
| Geometry and integration | Actual bank fixture coordinates/material/label height, practice-region placement, supported Vertex bridge/permission and cross-addon/native proof |

Initial five-row pagination is a layout default to validate, not a proven fit on every device. Optional additional stall ideas and pin-two/rotate-third remain outside committed launch scope. Approval of the default design does not authorize unreviewed significant code changes, unsupported Vertex edits or world deployment.

Implementation should proceed from approved policy/schema and versioned existing promises, through combat/schedule/score/reward services, then arena/stall custody and UI. Shared financial files require controlled integration. Plan matching source tests, cross-addon/native qualification, actual non-OP buyers/sellers, concurrent sales, recovery/restarts and paired backup/restore. New fixture experiments and live placement retain explicit scope/resource gates. Preserve unrelated version-migration work and all occupied world state.

Existing passing tests or a separate engine migration do not certify these new mechanics. Do not market a paid unlock as working until its complete feature is qualified. This document does not place buildings, issue prizes, change server rules live, deploy packs or start native campaigns.

## Supporting design and source notes

- [Teams, combat, funding, arena and implementation architecture](FACTIONS_AND_ARENA_INTRODUCTION_GUIDE.md).
- [Detailed shelf storefront, storage, permissions and recovery guide](SHELF_STOREFRONT_GUIDE.md).
- [Supplied Vertex Teams package findings, individual recognition and remaining decisions](VERTEX_TEAMS_PACKAGE_REVIEW.md).
- [Official shelf overview](https://www.minecraft.net/en-us/updates/copper-age-drop): three simultaneous display slots.
- [Microsoft ActionFormData API](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server-ui/actionformdata?view=minecraft-bedrock-stable): native form buttons and item-texture icons.

Source basis includes the existing economy stall UI/access rules, restock and storage-column contracts, verified wealth snapshot, bounty/streak services, Chicago event helpers, arena lifecycle and claim-protection bridges. Their legacy production behavior must not be confused with newly selected behavior described here.
