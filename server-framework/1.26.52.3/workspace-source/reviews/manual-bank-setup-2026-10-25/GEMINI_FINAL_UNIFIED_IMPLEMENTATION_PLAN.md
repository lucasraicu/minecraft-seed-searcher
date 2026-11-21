# Final unified Gemini implementation and qualification plan
Confirmed baseline (2026-10-27): survey the **final launch world after the operator finishes the arena, bank, plaza and other structures, before players begin**. Do not use the current test world or freeze the display before that setup is finished. This does not authorize moving structures, resetting world time or editing the existing test world.


Prepared 2026-10-26, America/Los_Angeles.
Workspace: `/Users/lucasraicu/Downloads/minecraft-seed-searcher`.

This combines BOTH Codex chats' remaining assignments: bank/economy, player
storage/progression, Special Requests, restocking, milestones, map/gazebo,
Daily/Mega lotteries, Treasury, Daily Crown Auction, PvP bounties, paid hunts,
tracking compasses, arena, streak powers and final integrated qualification.
Do not omit map/bank work because the narrower finance handoff excluded it.

This is the single completion checklist for the merged assignment. It does not
start workers or live operations. Preserve the two source plans and raw evidence;
this document supersedes their conflicting active instructions, not their history.
Follow existing AGENTS approval gates for significant architecture changes and
unsupported product alternatives. Completion of this document is not completion
of the implementation.

## 0. Entry, ownership and authority

- Read AGENTS.md, CODEX_HANDOFF.md, this whole plan and the source references.
  Inspect Git, actual source/tests, active processes and native budget. Reconcile
  stale claims against exact evidence; extensive dirty/untracked work must survive.
- One Gemini orchestrator coordinates all work. Until an explicit handoff, the
  existing finance/bounty chat retains sole shared core/schema/fee and shared
  platform/teller/index/command integration ownership. Auction presentation/item
  ownership remains separate. Before editing, record each exact owned path and
  obtain the existing owner's handoff or deliver a scoped patch for its integration.
  This aggregate request is not permission for simultaneous writers.
- Use High reasoning. If workers are used, follow bounded isolated snapshots,
  exact read/edit/build/test grants and dependency/write preflight. No more than
  four concurrent implementation workers; no overlapping output/shared-file edits,
  uncontrolled recursive delegation, permission bypasses or account rotation.
- No reset, stash, clean, revert, destructive overwrite, automatic commit/push,
  live migration/remodeling/deployment or unrelated process termination. Preserve
  original structure assets and all prior receipts. Fix evidence through new
  versioned artifacts, not rewriting failed attempts into passes.
- Create REMAINING_WORK_STATUS.md: requirement, current evidence, missing behavior,
  exclusive owner, dependencies and acceptance. Distinguish VERIFIED COMPLETE,
  IMPLEMENTED NEEDS INTEGRATION, NEEDS IMPLEMENTATION, NEEDS NATIVE/CLIENT PROOF,
  and BLOCKED. An exported helper or a mock test does not close an end-to-end task.

### Explicit conflict resolutions

1. The finance handoff contains newer Daily rules: variable funded prize UP TO100,
   quorum2,5coin tickets,5/account/Chicago DAY, Sunday-Friday22:00; Saturday off.
   The earlier plan's fixed fully funded100 prerequisite is superseded. Mega is
   200,10coin tickets,max3/week,quorum3, Saturday22:00; failed quorum fully refunds.
2. PvP bounties use TWO hunting sessions ending21:30, with nightly grace until
   midnight and final survival settlement after session2. This supersedes the
   earlier one-next-cutoff summary. Item Special Requests still expire after3days;
   these are different systems with different custody and reward rules.
3. Hunt acceptance costs2coins PER target and includes a distinct bound compass;
   multiple targets allowed. No free singleton acceptance/separate tracker charge.
4. Auction hard close21:30, settlement22:00, no soft-close extensions; current
   source contains part of that integration. Audit it instead of rebuilding it.
5. Fee overflow replenishes Treasury; historical burns remain burned. No unfunded
   Treasury genesis. Canonical free Treasury is royal:free. Use the full rules below.
6. Native evidence supersedes older statements that reward probing never ran:
   the finance chat's first native run FAILED overall, prepared23/24lots including
   bundles, failed Day14weakness, then failed on a stackable compass marker before
   KO/death/biome proof. Do not count the unreached tests as passes.
7. Latest recorded snapshot: core535/gameplay351/typecheckPASS, not the older
   346gameplay checkpoint. Refresh against current hashes before acceptance.
8. Prepared capability campaign has its own approved cumulative cap4957.79s (2026-10-27 amendment);
   it cannot borrow the older6000s storage-study cap. Recheck ledger before use.
9. Maps, geometry, storage optimization and gameplay tests remain IN SCOPE for
   the aggregate, despite being excluded from the narrower finance assignment.
   No new seed search, live geometry mutation or broad performance campaign.

## 1. Product rules: money, lotteries, auction, combat and hunts

### Currency, Treasury, fees and reward delivery

- Coins are safe whole integers;1diamond backs10coins. One authoritative financial COW root must count accounts, all escrows/public reserves, protected claims and cumulative historical burns exactly once.
- Canonical free Treasury hold is **`royal:free`**. Startup migration merges historical `royal_treasury` without minting or double-counting. Keep the immutable issuance/custody audit.
- **Daily ticket routing reconfirmed by the user on2026-10-27:** Daily ticket payments fund the Daily prize pot up to100coins; overflow goes to Treasury. This explicitly supersedes the earlier ticket-burn/no-prize-funding rule. No future ticket or fee burns.
- **No future fee overflow burns:** Sunday–Friday eligible commercial fees and Daily ticket revenue fill current Daily funding up to100coins; further receipts replenish the uncapped Royal Treasury. **Saturday commercial fees go entirely to Treasury.** Existing historical burns stay burned; do not resurrect their backing as spendable currency.
- Mega ticket payments remain fully protected refundable liabilities until quorum is decided; only successful-draw receipts become available Treasury revenue. Refund protection can exceed the200coin prize and cannot be spent on other events.
- Civic Rampage funds50coins; wilderness Ascension base reward200coins; Mega prize200coins. These need real reserved Treasury backing, not synthetic coins.
- The confirmed starting Treasury target is1280actual diamonds/12800coins, counted through the admin deposit flow; below250free coins alerts operators privately. Operator management does not authorize unbacked auto-refills. Never automatically initialize an unfunded Treasury or issue genesis backing twice.
- An operator replenishes Treasury by depositing additional real ordinary diamonds through authenticated native inventory custody with persisted intent/final receipt and replay protection. This must not also credit the operator's personal account.
- Bounty, Ascension, Daily and Mega money automatically credits the account, including offline accounts. Capacity/fenced accounts retain protected claims and safe retries. No mandatory teller/chest/claim command for coin rewards.
- Public sanitized announcements and appropriate harmless effects are required for verified bounty, Ascension and jackpot rewards. Differentiate credited money from a protected pending award; never repay on cosmetic retry. Preserve private and next-login receipts.
- A finite Treasury cannot guarantee infinite payouts. Existing code reserves250coins for a hunter's possible future50civic+200Ascension before accepting a hunt. This is a **partial engineering approach, not an explicitly chosen low-funds product policy**. Audit it against simultaneous hunts and the user's no-shortfall/no-streak-gating intent. Propose any consequential admission/funding change instead of silently minting, disabling existing streaks, or using another player's escrow. Fee replenishment reduces depletion but does not mathematically eliminate it.

### Daily Lottery

-5coins per ticket; **max5tickets/account/Chicago civil day**. This overrides every older max2or max5-per-round assumption.
- Variable funded prize, maximum100coins. At least2distinct buying accounts; one account buying5tickets is one buyer.
- Draw Sunday–Friday at **22:00 America/Chicago**. Saturday has no Daily draw and no Daily ticket sales.
- If quorum fails, preserve the current tickets and funded prize for the next eligible22:00. Do not wipe them at midnight or Saturday. Account per-day purchase limits reset by Chicago date, not by relog or waiting-round ID.
- After a successful draw, receipts after22:00fund the next eligible active round. No double allocation of the same coins. Persist winner before paying/announcing; never reroll on restart.
- Test DST, exact boundaries, clock rollback, shutdown spanning draw time, waiting rounds, buyer caps and historical paid commitments.

### Weekly Mega

-10coins per ticket, max3/account/weekly round. At least3distinct accounts. Prize200coins reserved before opening sales.
- Sales Sunday00:00 through Saturday21:59minute; close **22:00 exclusive** at the draw decision.
- Saturday22:00: quorum met => draw/pay; insufficient quorum => **cancel that week, fully refund tickets and release that prize reserve**. No next-day/next-Saturday postponement, no carried Mega tickets. Sunday starts a distinct round.
- Refunds have no fee and never enter fee routing. Ticket receipts cannot reimburse Treasury before their refund obligation is discharged lawfully.

### Auction

- Bidding starts00:00Chicago and **hard-closes21:30**. **No soft-close/anti-sniping extensions.** Financial settlement and reward claim availability at **22:00**, not immediately at bidding close.
- Keep contributed24-day catalog,10coin initial bid, minimum bid increment rules, operator-configured Day1, and stop after Day24 until another operator calendar is configured.
- Same-bidder increase debits only the difference; outbid refunds are atomic/protected. Settlement transfers actual winning escrow to the same Treasury and creates exactly one owner-bound item claim.
- Rewards remain exact native items: approved enchantments, full starting durability, physical bundles and weakness splash potions where catalog requires them. Unsupported items remain unavailable; do not silently substitute water/loose items.
- Coin rewards are automatic; auction **physical item claims are teller-controlled**, as implemented by the auction menu contract. Persist custody intent before writing inventory. Ambiguous/partial delivery blocks the original claim; never blindly reissue.
- Freeze saved catalog version/reward specification per claim. Changing the current catalog cannot alter old purchased entitlements.

### Bounty money and two-session timing

- Per target: civic pool max50 plus player principal max50 =>100total. Player contributions10/20/30/40/50, exact nonrefundable10% fee. Reject overflow before charging. No account seizure/Outlaw bond.
- **Two hunting sessions**, not48continuous hours: a bounty posted midday Day1 runs until21:30Day1, grace until00:00Day2, then runs until21:30Day2, when survival settles. Posting during21:30–midnight cannot create a past first session; schedule its first eligible hunting day and following day explicitly. Current helper treats such posts as starting the next day. Show exact dates in UI.
- Grace occurs **every21:30inclusive–midnightexclusive Chicago**: wilderness PvP disabled, tracking/payouts/bounty-kill gains paused. Arena matches continue.
- There is **no Day1survivor payout**. Final survival: full remaining civic plus half eligible player principal to target; half principal back to posters. Fees remain collected. Contribution ownership and independent expiry must not be lost in a pooled board.
- Four-hour manual cancellation lock remains; eligible cancellation refunds that poster's unclaimed principal in full, fee retained. Cancellation, expiry, bounty kill and Ascension must not spend the same hold twice.
- If a natural/PvE death has **no valid hunter attribution**: reset target streak, return civic funds to Treasury, retain player principal/bounty through respawn; mark those existing contributions' survivor share forfeited. If unclaimed at final expiry, refund their principal fully to posters. A new later contribution must not inherit unrelated forfeiture accidentally.
- Fall/lava/mob death **within10seconds of last valid hunter damage** credits that hunter, with same-dimension/provenance checks. Exact10seconds is expired. Jumping off a cliff cannot deny a hunter. Expired/offline/session-stale/ineligible tags must not authorize payment.
- Poster head/trophy entitlements must be delivered through idempotent native custody or explicitly remain pending; current records alone are not physical delivery.

### PvP, streaks, arena isolation

- Ordinary wilderness PvP is disabled. Having a bounty alone does not authorize every player to attack: a hunter must **accept that specific funded wanted target's bounty** first.
- Only that accepted hunter/target pair can initiate sanctioned hunting combat. The wanted target may retaliate against the actual attacker, with the established10second specific retaliation tag. Being wanted does not allow attacking unrelated innocents.
- Wilderness PvP is disabled during grace even if a hunt is accepted. Arena combat may continue. Block cross-zone/projectile/secondary-damage bypasses and teammate/outsider arena attacks without blocking natural damage.
- Eligible accepted bounty kills increment killer's wilderness streak/Slayer once. Ordinary non-bounty kills do not increment it and should be prevented by policy. **Losing a bounty fight resets the victim to0**; best streak persists. Natural/PvE death also resets. This is the final user clarification; discard the briefly discussed “PvP never resets” alternative.
- Arena still settles wagers and Glory Elo, but **never increments OR resets wilderness streaks/Slayer/powers/bounties or triggers Rampage/Ascension**.
- Arena1v1/2v2 at5/10/25per-player stake, decisive10%house fee; solo winning2v2 teammate receives full team purse if partner disconnects. Disconnected player gets0winnings/positive Elo; if losing, normal Elo loss applies. Floor500, normal winner gain preserved. Draw/time>5minutes =>100%stake refunds,0fee,0Elo. Existing pure modules/tests specify arithmetic.
- Personal gear stays. **Normal durability wear is allowed**, superseding zero-wear restoration. Native KO must still prevent actual arena death/inventory loss. No unapproved loaner-kit switch. Six-second protected GG then commissioned safe return; individual2v2disconnect elimination only.

### Final hunt acceptance / compass rule — NOT IMPLEMENTED YET

- **Accepting each target's hunt costs2coins and automatically gives its own target-bound compass.** There is no separate paid tracking step.
- The hunter may track **multiple different wanted targets simultaneously**, paying2coins for each. Do not keep the current single-target singleton or silently replace a prior paid compass when accepting another target.
- Compass is undroppable from inventory. It disappears when **its bounty is claimed or finally expires**, or **the hunter dies**. It stays through grace, with tracking paused.
- Do not add automatic expiration on hunter logout, unrelated target natural respawn, changing held compass, or accepting another target. Voluntary abandonment/refund policy was not selected; do not invent it.
- Reject insufficient capacity/funds before charging. Charge and native issue require an explicit durable protocol; no free compass on failed payment and no second charge/reissue on retry. Partial/ambiguous native writes need a protected incident/claim, never a guessed full refund.
- Item identity must bind issuer/owner, target, bounty episode and license nonce to authoritative state; lore/name alone never authorizes hunting or tracking. Prevent copies, container/offhand moves, grave/respawn duplication, cross-account use and stale episode reactivation.
- `ItemLockMode.inventory` or slot lock must be qualified natively for actual inventory/container/drop behavior; do not assume undroppable from property assignment alone. Hunter-death invalidation must occur before a grave/drop can become usable. Remove invalid items on observable inventories/equipment/relogin; server entitlement expires immediately even when an item cannot be reached.
- Track held target compass only; sample30seconds or5seconds for target streak7–9, preserve privacy and sampled age. Approved fallback is held compass direction/approximate distance/biome HUD; different dimension/offline/unknown biome show honest unavailable status. Grace pauses tracking. Coordinate shared action bar priority.

### Powers/abilities still required

Reuse the original plan's wilderness tiers:3–4short SpeedI+hunger,5+SpeedI/NightVision/flame2.5s/2absorption hearts30s refresh,7+qualified crit SlownessI1.5s/Phoenix once per streak/radar5s. Suppress arena effects without destroying legitimate potion/beacon effects. A10theligible wilderness bounty kill alone triggers200Treasury Ascension plus that ascender's own funded civic/player pools, Hall of Fame and power/streak retirement. Do not pay from the10thvictim's escrow twice. Claim and progress once.

Hunter/target abilities include heartbeat150m, adrenaline5sSpeedII/120scooldown, executioner trail below8HP, Silent Stalker selective footstep/vibration suppression100m, and Turn the Tables(+6HP capped, transfermin(5,defeated hunter available coins), revoke that hunter license, preserve target bounty, no counterkill Slayer gain). Selective client visibility, critical detection, Phoenix/totem ordering and silent vibrations require real capability proof. If unsupported, report and obtain approval for an alternative; do not rename sneak/invisibility as implementation.

## 2. Product rules: bank, market, requests, milestones and world

- Exchange1diamond=10coins; withdrawal11coins/diamond including1fee. Seller5%tax
  carries fractional liability per seller and automatically deducts whole coins.
- Stall progression:10coins opens5ACTIVE listings; +10to10; +20to20. All players
  use the new progression. Terminal SOLD/DELISTED records do not use active slots.
- Special Requests:1free active request, +10coins upgrades to5;50open bank-wide.
  Full quantity delivered by one fulfiller at once; pending earnings payout;
  poster-owned protected storage; full-space requirement before collecting goods;
 3-day expiry, cancellation before fulfillment, full reward refund, no posting fee.
  Ordinary stackables plus special requirements the native API can verify.
- Twenty user-arranged columns:3market double chests+1request double chest each.
  First service enablement reserves one entire column; second reuses it. Free
  teller/card activation alone reserves nothing. Never mix job custody and stock.
- Paired card carried anywhere in inventory/offhand; authenticated account is
  identity. No Xbox-ID or transferable bearer credential. Preserve replacements,
  undroppable behavior, full-inventory retries and clear missing-step messages.
- Restock exact seller quantity/price/identity. Ordinary stacks automatic; special
  items explicitly approved per queue entry. Never consume other escrow/recoveries.
- Latest20completed receipts; unread totals independently retained/acknowledged.
  Public delivered-sale attempt persisted before send; tax/net private. Rare
  crash loss preferred to repeated attempts. No announcement of uncertain delivery.
- Wealth is available+pending+own funded request rewards, not public Treasury.
  Day counter/richest message every actual new Minecraft day, including sleep;
  no hourly loop, login replay or currency award. Honest tie/offline handling.
- Five tellers, leaderboard on wall only; leftentranceMarket, rightentranceWealth,
  formerATMwallSpecialRequests. Clickable boards/short labels/paginated forms.
- Derived bank removes requested eight front benches/obsolete fixtures; preserve
  five teller chairs and original/live bank. User places upstairs storage/stalls.
- Bank nonOP no break/place/unauthorized interaction; allow public tellers/stalls/
  boards. Block all explosion damage; preserve fast staff/upstairs guard. Qualify
  pearls/chorus/wind/external projectiles without claiming universal before-teleport.
- Preserve milestones1-8;9-16 exact triggers in work package below. Reliable Courier
  requires five distinct requests, same poster permitted; Central Banker500coins.
- Map8x8level1/256tiles over unchanged2048border; no silent border shift/81maps.
 64empty frames or waypoint visits are not populated maps or full pregeneration.
- Target phone/tablet/PC/consoles through native forms and ordinary interaction.
  No required chat typing, hover or special gestures. Commands may remain optional.
  Phone/iPad available initially; actual other client/connection tests pending.
- Four weeks is an estimate; operators handle closure. No automatic reset or
  disposal of unresolved claims/deliveries.

## 3. Existing implementation and evidence to preserve

Paths below are relative to `server-addons/economy/`.

### Shared foundation already contributed

- `src/core/{engine,storage,ledger,types,cow_storage}.ts`, `cow_runtime.mjs/.d.mts`: selected COW development backend, migrations, intents/final publication, recovery fences, transfers, accounts, delivered sales/tax carry, auction data.
- `src/core/financial_state.ts`: monetary liabilities, public holds, operation binding and bounded JSON payloads; includes `SALE_ESCROW` and `SERVICE_STATE`. Do not regress either chat's fields.
- `src/core/financial_gateway.ts`: cloned synchronous drafts, conservation/caps, shared-root commit, bounded monotonic request receipts, protected payments/retry. This is new work requiring independent audit, not a proven universal replacement for engine native custody operations.
- `src/core/fee_router.ts`: latest date-aware Daily100thenTreasury/no-future-burn routing; engine withdrawal/sales connected. Audit all other fee callers and old pure policies for inconsistent behavior.
- `src/core/auction_calendar.ts`: hard21:30/v2timing/22:00settlement, historical validation; engine startup migrates OPEN legacy timing and canonical Treasury. Inspect whether previously admitted legacy bids need explicit user-visible migration notice.
- `src/core/crown_claim_port.ts`, `engine.deliverCrownClaim`: native intent/final/block-on-ambiguity interface; `depositRoyalDiamonds` consumes actual diamonds with monotonic request identity. Native caller must authenticate operator.

### Partial services and production glue

- `src/core/lottery_services.ts`: real Daily/Mega account debits, funded reservations, quorum/refund/payment, notices/inbox, civil schedules. Needs full independent schema/fault/end-to-end/native review.
- `src/core/combat_services.ts`: funded contributions/cancellation/survival, progress/civic/Ascension, accepted hunt, queue escrow/outcome payments, captured death markers and counterkill. **Current acceptance is still free, single-target `combat:hunt:<hunter>`, separate2c`purchaseTracker`. Replace with latest multi-target paid compass protocol.**
- `src/core/pvp_policy.ts`: accepted hunt/retaliation/grace/protected/arena predicate. Runtime producer must be audited against all source kinds.
- `src/gameplay/financial_gameplay.ts`: actual service installer, Daily/Mega/bounty/leaderboard/Treasury commands, intervals, public/private rewards, damage tags/death producer, basic compass HUD/heartbeat. Several limitations below remain.
- `src/gameplay/{index,chat_and_commands,teller_ui}.ts`: installs financial subsystem and routes aliases; teller has added auction action. Preserve activation/card/session/proximity guards.
- `src/gameplay/crown_finance_adapter.ts`: maps item owner's menu ports to finance; prepares exact items and uses preselected empty native inventory slots/receipt checks. **Currently passes `nativeQualified:true` based on runtime preparation rather than complete capability qualification; review and replace with honest tested qualification, not unconditional enabling.**
- `src/gameplay/combat_integration.ts`: prior fail-closed native gate/recovery wiring; delegates commands to finance. It still only calls `setFinancialCombatPort(undefined,classifier)`; **real arena admission and result settlement are not operationally bound**.
- `src/runtime/{combat_runtime,combat_recovery_store,combat_lifecycle}.ts`: reviewed queue/session/KO/tick/draw/recovery fixes. New allowEquipmentWear flag skips durability restoration for production configuration; unqualified default gates stay closed.
- `src/runtime/tracker_compass.ts`, pure `bounty_engine.ts`, `colosseum_engine.ts`, `streak_powers.ts`, `mega_lottery.ts`, `royal_treasury.ts`: prior helpers/tests. They are not automatically authoritative production consumers. Older fee/expiry text inside helpers/UI is stale unless explicitly updated.

### Recorded verification and native evidence

Latest observed pre-handoff results (refresh from checkpoint; tests are not native proof): core535passing; gameplay351passing; strict typecheckPASS at its recorded snapshot. Earlier runtime184/bank136 and historical full-suite counts are stale until rerun against current integration. A fresh typecheck/core/gameplay handoff run is captured separately in the checkpoint.

The latest target-bound2cautomatic/multi-compass request has **not** been implemented or tested. No custom hunting-compass item has been added yet. Current assets still do not satisfy that request.

Native artifacts:

- `server-addons/economy/tools/bedrock/combat_finance_capability_probe.js`.
- `reviews/colosseum-fix-implementation-2026-10-26/native_capability_bundle.js`, `NATIVE_CAPABILITY_BUILD.json` (frozen tested bundle/source hashes).
- `NATIVE_CAPABILITY_ATTEMPT1.json`, `NATIVE_CAPABILITY_RESULT.json` — first real run **FAIL**, not overallPASS.
- `native_capability_check.py`, `NATIVE_CAPABILITY_BUDGET_APPROVAL.json`.

First BDS run verified actual simulated-player diamond deposits, backed Treasury replenishment, native COW property/lottery account settlement and cold object reload. It successfully prepared23of24auction lots, **including physical bundles**. Day14failed weakness potion resolution: `InvalidPotionEffectTypeError: PotionEffectType <weakness> does not exist. Prefer to use MinecraftPotionEffectTypes enum.` Item owner must fix native identifiers/effect inspection and preserve exact standard weakness semantics.

The run then failed while setting a dynamic property on an ordinary stackable compass used as a **probe inventory marker**: `UnsupportedFunctionalityError: Cannot set dynamic properties on stackable items.` Actual native KO, death prevention, inventory retention and biome tests were **not reached**. Correct marker to a non-stackable supported item, then continue. For the actual product compass, qualify a dedicated non-stackable custom item (max_stack_size1) or another approved exact target-bound representation; never pretend ordinary compass dynamic properties work.

### Capability campaign budget and safety

User explicitly approved300additional seconds on the same existing ledger for this prepared capability assignment. Baseline4357.79seconds; absolute cap **4657.79**. First run charged15.93; current used **4373.72**, remaining **284.07** at handoff. Verify live ledger before reserving/executing. Ledger:

`/Users/lucasraicu/Downloads/minecraft-all-systems-qualification-20261025/budget.json`

Campaign`combat-finance-capabilities-2026-10-26`; pinned image`bedrock-verification-poc:1.26.52.3`, IDprefix`cf479afd0ab8`. Runs are isolated, marked outside-Git scratch worlds,60secondmaximum per current wrapper, global BDS lock, CPU/memory bounds, same cumulative ledger. Do not reset usage, silently borrow storage-study allowance, create a fresh budget, change accounts or expand the cap. If more is required, prepare the exact next probe and request approval.

Docker was launched to restore native-check availability. At that handoff no containers were running; inspect current state before executing. No live world was deployed/edited. Preserve prior scratch/receipt logs; runner must not overwrite an earlier attempt without archiving it. Pinned base-level hash and tested bundle source are in artifacts. Real clients are absent: do not claim mobile/console/PC or authenticated session/device qualification from simulated players.

## 4. Work packages and dependency order

A is the common financial prerequisite. Bank B precedes stock/request C. Combat
packages D-G and lottery/auction H consume A's frozen interfaces. Bank UI I and
milestones J consume completed domain transitions. Map/assets K can run separately
on exclusively owned paths. L is final integrated verification and release review.
Native capability checks should run early enough to expose blockers before sales.

### A. Unified finance, migration and schema hardening (high risk)

1. Reconcile exact working tree/hash and shared ownership. Freeze a compatibility contract for other agents before coding. RetainCOWintent-before-native/final-after-native protocol; do not insert accidental four-publication transactions.
2. Audit new gateway for same-engine multi-instance/reentrancy, stale snapshot/revision conflicts, payload schema/version/unknown fields, aggregate numeric overflow, safe cursor keys, cloned draft escape, account cap/protected claim correctness and root-publication ambiguity. Generic `read<T>` casting is not deep domain validation. Validate every saved service record before admitting financial actions.
3. Financial transitions must update domain metadata, account coins, escrow, claims and replay receipts atomically. No money in recovery markers, player lore, module globals or a second gameplay dynamic-property root. Claims/offline payouts count exactly once in server wealth; public Treasury is not player wealth.
4. Implement paid multi-target hunt + exact compass issuance with preflight capacity, stable licenseID, persisted pre-native intent, confirmed delivery/fee routing and ambiguity handling. Repeated same request returns original receipt; retry/old episode cannot grant another item. Reserve actual future commitments without imposing an unapproved global gameplay restriction; document low-funding alert/shortage handling.
5. Audit fee router coverage: withdraw, sales fractional carry, stall/open/upgrade/request fees, arena house cut, bounty fees, paid hunts and Daily tickets. Update obsolete pure-policy burn consumers; preserve historical burns and grandfathered funded liabilities. Make returned receipts describe actual Treasury funding rather than a fictitious burned amount.
6. Harden native Royal replenishment partial/remove-then-throw/final-failure/actor-sequence recovery. Audit operator permissions at every native entrypoint; UI/script data cannot impersonate an operator or mint backing.
7. Bound/gccompleted holds/cursors/notices/trophies/history without losing replay protection. Current8192service-record ceiling is a defensive stop, not a retention strategy. Receipt retirement must not make a prior operation executable again.

Also retain prior bank storage acceptance: v1/v2migration retains old receipts,
identity/ownership, tax carry and historical burns; malformed/unbalanced versions
fail closed. Protect both retained roots, recovery references and active intents
through bounded GC. Test cold restart, negative/overflow values, lost child/root
writes, publication ambiguity, native custody and protected cap-limited payments.
World-property readback is not proof of synchronous disk flush. Preserve original
intent/final sequence rather than wrapping each save into two extra publications.

Preserve independently bounded operation, recovery and lifecycle admission budgets
from the approved specification (including the1,000-operation/lifecycle envelopes
and reserved repair capacity). Full business admission must not prevent recovery
of previously admitted work. Verify byte limits as well as record counts; do not
silently shrink fixtures to make persistence or custody tests pass.

### B. Activation, paid progression and four-chest columns

Affected areas: existing `player_storage_columns`, registered/native bank storage,
engine progression and assigned teller/card/stall UI owners.

- Register and validate the user-placed20columns; prove54slots per double chest,
  correct pairing, loaded state, distinct roles and no alias across players.
- Activate cards without allocating storage. Enabling first service atomically
  allocates a column; stall opening charges once. Never seize someone else's
  contents or recovery references. Reuse mapping for second service/upgrades.
- Implement paid tiers and enforce ACTIVE limits under engine locks, including
  stale submissions. Terminal lot IDs do not consume ACTIVE capacity.
- Give specific errors for unactivated/missing/foreign card, disabled service,
  insufficient funds, no free column, storage full/unloaded and recovery fences.
- Display assigned stall/column and current tier. Preserve undroppable/offhand
  protection, replacement retries and inventory-full handling.

Acceptance: job-first/stall-first, concurrent allocation, duplicate payment,
upgrade/cap rejection, restart, foreign card, inventory full, all columns used,
mispaired/unloaded chests and no free market access from enabling requests.

### C. Exact restocking and item Special Requests

- Introduce/finish authoritative templates, role-tagged custody and special-item
  approval queue. Restock after whole-bundle sale; do not wait for a nonexistent
  zero-count listing. Underfilled stock must wait without shrinking bundle size.
- Never scan-and-consume arbitrary matching escrow/recovery stock. Persist item,
  slot, operation and ownership references; recover uncertain transitions safely.
- Finish reference-safe sold/retired lot handling and bulk stock returns up to
 162slots without dropping unresolved evidence or overflowing admission budgets.
- Complete request creation, reward hold, exact matching, full fulfillment,
  pending-earnings payment, offline poster storage, collection, cancellation and
  three-day expiry. Reject unprovable special properties, partial submissions,
  self-fulfillment where prohibited by the approved spec and competing double claims.
- Collection requires space for the complete delivery. Keep fulfilled goods
  separate from market stock and preserve them through expiry/owner absence.

Acceptance: real engine plus native-container adapter cases for full inventory,
full storage, special item mismatch, simultaneous fulfillers, insufficient stock,
crash at each custody phase, restart, expiry/cancel races, no duplicate reward and
no stolen listing/recovery stock. Capacity failure must have zero partial effect
or an explicit quarantined recovery state, never a false success receipt.

### D. Bounty lifecycle, accepted-hunt PvP and death producers (high risk)

1. Replace singleton hunt representation with per-hunter/per-target/per-bounty-episode licenses; update `isAcceptedHunter`, policy, UI, tags, counterkills and all tests. Natural death/respawn retains the appropriate target episode and posted principal; completed episode revokes all associated hunter permissions/compasses.
2. Finish two-session timing with exact first-cutoff/midnight/final-cutoff/DST boundaries. Maintain independent player contribution deadlines and civic episode ownership. Add actual UI dates/countdown/grace status; no fabricated “Chicago” label on a UTC ISO time.
3. Enforce all unauthorized player damage paths, including projectile owners, retained arrows, tridents, splash/lingering effects, explosion/fire/secondary damage and cross-zone shots. Current handler checks direct `damagingEntity.typeId==='minecraft:player'`; that alone is not full PvP protection. Qualify native provenance and report uncontrollable paths. Do not cancel natural damage globally.
4. Preserve10second valid hunter environmental attribution through native event order and correct target incarnation. Current tags/retaliation are in-memory; design conservative shutdown/reconnect/restart semantics and durable pending death proof. Do not classify a sanctioned cliff kill as a natural refund event.
5. Fix death-capture lifecycle edge cases: direct `wildernessDeath` non-bounty deaths can advance the victim life sequence without a corresponding gateway replay cursor; do not demand contiguous financial request nonces equal every native life count. Pending markers must be persisted/acknowledged idempotently without blocking unrelated due settlements forever.
6. Current pending-death resolution can be poisoned by mixed expired/live contributions: `settleExpired` skips a pending target, while kill resolution rejects an expired contribution. Resolve deadline/kill ordering atomically using captured event time; pay live eligible principal and settle unrelated expired ownership without a permanent loop. Test offline recovery and exact cutoff races.
7. Counterkill and eligible mutual-bounty cases need explicit deterministic ordering: avoid treating every dead accepted hunter as a counterkill when both players were wanted. Use the recorded initiating/retaliation relationship. Preserve wanted bounty, transfermin5once, heal6only after confirmed outcome, revoke the dead hunter's licenses and reset victim streak correctly.
8. Apply native death/disconnect rules conservatively. Native logout grave custody is still unproved; never clone offline inventory or announce a pending marker as execution. Use existing Grave vendor protocol/qualified death path or report unsupported behavior and obtain a fallback decision.
9. Add measured bounded event indexes: avoid scanning every account/hold on every pre-hurt/player/tick. Persist definitions; cache validated immutable indexes by committed revision, not stale arbitrary mutable globals.

### E. Compass item, removal and HUD (high risk)

1. Add a dedicated BP item and RP texture/name/icon with maxstack1 and exact target identity. Prefer the approved HUD fallback; a compass-shaped item need not lie about native needle targeting. Use appropriate custom asset workflow; preserve existing bank-card/RP assets.
2. Qualify dynamic properties, inventory lock/drop/container/hopper/crafting/offhand restrictions. Mark item nontransferable/owner-bound. Remove only this system's generated compasses, never players' unrelated vanilla compasses. Duplicates/forged items cannot activate a second entitlement.
3. Hunter death revokes all their licenses immediately. Delete from native inventory/equipment before safe drop/grave transfer where supported; on respawn/login/container observation remove stale physical remnants. Do not duplicate a deleted compass because another client/instance retains a copy. Bounty claimed/final expiry revokes only that target episode across all hunters.
4. Holding each of multiple compasses selects its exact licensed target.30/5second sampling, approximate distance/direction/biome/age, offline/dimension/grace status, HUD priority, batched target query/sample caching. Current HUD uses any vanilla compass and one singleton entitlement; this does not satisfy the final request.
5. Remove separate paid tracker menu and old free-accept copy. Display2coins includes compass; full inventory/no coins/paused hunt/stale target errors before charging. Real callback and native delivery tests, not just fake item text.

### F. Arena integration and native protection (high risk)

**User clarification, 2026-10-27:** An arena defeat is a knockout, never a vanilla death or gravestone. Return players to the commissioned arena entryway with their own inventory and equipped items retained; ordinary gear wear remains allowed. The spectator and final return positions are at that entryway. Never implement this by merely skipping grave creation after a real death, since that does not protect items. Keep admission closed until native knockout protection, including actual remaining golden hearts, is verified.

1. Finish surveyed commissioned arena placement/config (dimension, bounds, valid safe return/spectator/fighter spawns). No sample coordinates enabled by default. Add authenticated operator setup/validation; do not fabricate a surveyed arena origin.
2. Bind financial accountIDs to native player entityIDs explicitly. Pure finance currently stores participants as accountIDs; runtime uses native entityIDs. Do not pass either unconverted, or disconnect/KO/claims will target the wrong identity.
3. Provide real `ArenaAdmissionPort` to `setFinancialCombatPort`: qualified players, queue matching/preformed/solo2v2, atomic original stake reservation, revalidation immediately before staging/ACTIVE, native placement, frozen ratings, outcome receipts and shared-root settlement. If native staging fails after reservation, persist a safe refund/cancellation instead of a fake queue success.
4. Persist/derive arena match lifecycle across crashes. Current code cancels reserved queued matches on restart but financial record is not updated with runtimeACTIVE/GGprogress/outcome. Never refund a previously committed win or silently forfeit an unfinished match. Resolve final outcome once; protect GG/writable queue/session incarnation.
5. Keep arena active through wilderness grace. Natural damage/cross-boundary/projectile/outsider/teammate behavior must match registered match state; no world-wide default safe rectangle.
6. Rerun real player native KO/nonlethal/no-double-damage/inventory/equipment tests, including armor/absorption/totems/Phoenix ordering and subsequent same-tick lethal effects. Ordinary gear wear is permitted; remove production no-wear snapshot/restoration paths/copy claims. Do not preserve dangerous raw-damage assumptions if native evidence disproves them.
7. Final purses/refunds/Elo/offline disconnects need production-entrypoint tests for all modes/tiers and actual bank effects. Arena never alters wilderness stats, including natural-looking arena falls, GG deaths or disconnects.

### G. Powers, target/hunter abilities and trophy delivery (high risk)

1. Persist authoritative streak/Phoenix use/cooldowns/Hall entitlements in financial service records or versioned nonmonetary root metadata committed consistently; runtime caches consume it. Current `combat:effect:*` records are written but not consumed. Do not claim effects exist because a pure helper returns them.
2. Add idempotent effect pump with meaningful TTL/session guard, owner-aware potion precedence and native after-commit execution. Retrying a cosmetic cannot replaymoney or restore a spentPhoenixcharge. Arena suppression must preserve unrelated external effects.
3. Wire actual lethal Phoenix interception with durable consumed-state recovery before rearm; native fatal/totem ordering must be qualified. Protect from multiple same-tick callback reentry. Test death canceled =>no bounty/streak/grave payout.
4. Finish heartbeat/adrenaline/counterheal/radar/qualified crit/target-only trail; report Silent Stalker/client-selective particle limitations honestly and obtain a replacement decision if unsupported.
5. Deliver poster head/trophies, Hall presentation and player cosmetics via exact durable claims/native custody. Current `trophy:*`/Hall records are only data. Bound particle/sound counts and protect privacy; no public precise coordinates or accountIDs.

### H. Daily/Mega lotteries and Crown Auction integration (medium/high risk)

1. Audit Daily/Mega service state validation/replay, stale form round identity, civil-datequota, waiting-entrycap, cap-blocked/refund recovery, fixed winner entropy and outage catchup. Current formulas use bounded random rejection sampling; verify unbiased behavior and no rerollafterambiguouspublication.
2. Correct startup/open/subscription retry after bankcommissioning/maintenance. One failing subsystem must not stop every other scheduler/claim/notice pump. Current single tryblock can starve bountyexpiry/auction notices after one error; split bounded independent recovery without swallowing faults.
3. Pending reward claims need periodic/relogin retry and accurateupdated pending/private status. Notifications are at-most-once **attempts**, not proof of client receipt; do not falsely promise exactly-once delivery. Current live reward inbox may remain unread and repeat at next login despite immediate private message; define/implement honest deduplication.
4. Bind other chat's Auction menu/item modules to authoritative finance contract and exact catalog receipts. Gate unsupported Day14untilnativefixed;23other lots' preparationPASSdoes not certify full delivery. Review unconditional`nativeQualified:true` in current adapter and prove its actual readback/capacity/session/custody checks.
5. Finish operator24-daycalendar setup, hard21:30close/22:00settlement, daily selector/noautomaticcalendarrestart, oldOPENstate migration and public auction winner/reward notice. No bids on unsupported/unqualified lots.
6. Tellers/card/registered wallboard dispatch must reach correct services: lottery menu/auction/bounty/wealth rather than all terminals going to `openTerminalLeaderboard`. Keep card activation/replacement/proximity/session guards, server account identity, no lossy reward issue. Do not allow caller-supplied claim ownership or a remote command to bypass teller-only itemdelivery.
7. Reconcile all player copy/docs/policy registries. Old master/JSONfields still contain20:30rollover, max2Daily, burnoverflow, unlimitedTreasury, freehunts, separate2ctracker and zeroarmorwear. Preserve historical evidence but make active instructions unambiguous.

Consume the existing Crown menu/claim ports, caller-owned form sessions and exact
reward adapter. Verify all24native lots AND actual delivery readback. Freeze the
purchased reward definition/version in saved claims. Preparation is not delivery;
API availability is not native qualification. Preflight whole-lot capacity, persist
native intent first, finalize once or block ambiguity. Restore neither payment
nor item automatically after an uncertain physical write. Prevent bids on
unsupported lots. Ask for a concrete product decision if exact approved items
cannot be produced on the pinned runtime; never silently substitute.

### I. Bank boards, protection, receipts and progression feedback

- Correct distinct Market/Wealth/Request board dispatch; investigate overlap
  between existing listeners so a single interaction cannot open two forms.
- Verify five teller coordinates/services, registration and commission gating;
  remove teller leaderboard routing while retaining public wall access.
- Finish paginated directory, request flows, seller receipt browser and exact
  unread acknowledgement. Revalidate identity, session, proximity and revisions
  after every asynchronous form; cancel/stale forms have no financial effects.
- Verify floating stall/board labels update after ownership/stock changes and
  reconcile after reload without duplicate entities. Sounds/particles must follow
  confirmed success; cosmetic failures cannot retry a financial transaction.
- Verify paired cards, transfers and private sales notices in actual startup.
  Public sale attempts are claimed persistently before send, once per delivered sale.
- Install the existing day/richest scheduler once, using fresh authoritative
  available+pending+own-funded-request wealth; honest ties, offline eligibility,
  safe names, correct world day, sleep, reload/backward-time/no-player behavior.
- Finish bank protection across break/place/explosions/storage/entity/frame use,
  pearls/chorus/wind charges and external projectiles. Keep one-tick boundary
  protection. Do not claim all teleports are cancellable before movement.
- Verify reusable template changes, five teller chairs preserved, allowed front
  fixtures removed, correct wall placement, orientation and bootstrap lifecycle.
  Original authoring structure and existing live bank remain untouched.

### J. Milestones and trusted producers

Preserve original1–8. Catalog presence is not completion; wire actual persisted,
recovery-safe producers to the companion and verify ACK/retry boundaries.

| # | Milestone | Trigger |
|---|---|---|
|9|Market Maker|500verified delivered gross stall-sales coins|
|10|Special Delivery|First fulfilled eligible item request, reward committed|
|11|Don't Blink|Qualified genuine Overworld Stalker encounter; no debug/timeout award|
|12|Central Banker|500verified wealth: available+pending+own funded request rewards|
|13|Back in Stock|First delivered sale of an automatically restocked bundle|
|14|Help Wanted|Another player fulfills and is paid for your request; offline poster supported|
|15|Reliable Courier|Five distinct completed requests; same poster permitted|
|16|Back from the Dead|First successful key release of your own nonempty grave|

No milestone coin grants. Verify canceled/failed/recovered operations, repeated
events, restart, offline recipients and producer acknowledgement without false
awards. Preserve grave release and Stalker pending-proof identity validation.

### K. Realm maps, bank/gazebo assets and packaging

- Qualify actual256block map-grid snapping against the unchanged2048border and
  bank reference center; do not silently shift border or substitute81maps.
- User decision2026-10-27: fixed **Server Day0** snapshot. Verify all64physical
  maps/wall positions, lock each displayed map, prove later terrain edits do not
  update it, and verify persistence/protection/portability. No unlocked explorer
  auto-update workflow. Marker behavior needs separate native/client proof.
  Empty frames and64waypoints are not
  filled maps or proof of16,384generated chunks.
- Reuse safe resume-aware survey tool. Return command dispatch is explicitly
  unverified arrival; survey targets Overworld and reviewed return dimension.
- Verify protected frames, public gazebo circulation and working terminal access.
  Confirm canonical grass gazebo copies and derived bank geometry in packages.
- Confirm advancement-book mobile button, current Stalker/grave scripts, custom
  blocks/models/textures, all required scripts and milestone companion in FINAL
  archives. No manual live-file copying as packaging acceptance.
- Update setup guide against actual selected dedicated VCMC Server, exact packs,
  config/hash evidence and16milestones. Avoid unsupported device/performance claims.

## 5. Integrated acceptance, native qualification and release

### Commands / dependencies

Pinned Node20.20.2 at`/private/tmp/minecraft-economy-node-afea68f4c6280aa3/node`. Its exactSHAis in`reviews/all-systems-execution-2026-10-25/worker-runtime-manifest.json`; temporarybinarywasrestoredafterrebootfromidenticalinstalledNode. Prepared offline dependencies: samefolder`worker-runtime.tar.xz`; do not silently upgradeSDK/TypeScript/esbuild.

From repositoryroot:

```sh
python3 reviews/colosseum-fix-implementation-2026-10-26/worker_check.py smoke
python3 reviews/colosseum-fix-implementation-2026-10-26/worker_check.py typecheck
python3 reviews/colosseum-fix-implementation-2026-10-26/worker_check.py core
python3 reviews/colosseum-fix-implementation-2026-10-26/worker_check.py runtime
python3 reviews/colosseum-fix-implementation-2026-10-26/worker_check.py bank
python3 reviews/colosseum-fix-implementation-2026-10-26/worker_check.py gameplay
python3 reviews/colosseum-fix-implementation-2026-10-26/verify_snapshot.py test
```

`tools/crown_check.mjs` has dedicated exact native-shaped reward tests; run it with pinnedNode/prepareddeps too. Tests are discovered only under registered`tests/{core,runtime,bank,gameplay}`or explicitly executedCrown/qualificationrunners. Do not claim a rootfiletest ran because it exists.

Also run `python3 -m unittest tests.auto_surveyor_test` for the survey fixes and
the existing compatibility/book, template/gazebo/board and packaging suites for
their respective changes. The all-systems `worker_check.py` remains available
under `reviews/all-systems-execution-2026-10-25/`; inspect the exact action list
before using it. A stale wrapper/mock or undiscovered test is not acceptance.

### Essential cases

- Conservation aftereverypublication, negative/overflow/duplicate/unknownpayloadrejection, protectedclaimsandmultipleholders, partialnative transfer and rootwrite/readbackfailure, realcoldprocessreplay/ackretirement, legacyCOWmigration/oldburn/Treasurymerge, garbagecollection/pinbudget.
- Daily5max/account/day across relog/midnight/DST/carryover/Saturday, nonretroactiveafter22:00funding, zero/one/twobuyers, refunds/entropy/fixedwinnerandofflinecaps. Mega3buyers/countlimits,200prizeplusrefundsover200, nocancellationfee/nopostponement, Sundaycycle/outagecatchup.
- Bountytwo-sessionfirstcutoff/grace/midnight/finalsettlement, independentposters, noDay1payment, canceled/claimed/expired/Ascensionrace, naturaldeathforfeiture/retainedprincipal, hunterfalltag10secondexactboundary, session/dimension/projectileownership.
- PvPoffordinary/noacceptedhunter/nofundedwanted/grace; acceptedpairandactualretaliationonly; arenaopponentsallowedthroughgrace; teammate/outsider/cross-zone/nonplayernaturalcases; no frozen/missingfinancialgateway allowingunauthorizedPvP.
-2coinper-targetlicense+onecompasseach, multipletargets/copies/identityswap/duplicateclick/fullinventory/nativewritefault, targetepisodeend/allhuntersrevoked, hunterdeath/noGravedupe/relogin/container/offhand/drop, gracepauseandresumedHUD.
- Allarenamodes/tiers, originalescrow/fullrefunds, individualdisconnect/fullsolopurse/zeroDCpositiveElo/offlineDCnormaldefeatdeduction/floor500, same-tickmutualfinalKO/2v2survivor/GGtimeout, norealarenadeath/noitemloss, normalwearallowed, exactaccount/entitymapping andnativeperksuppression.
- Actualproducerstowagers/bounty/Ascension/lottery/treasury/bid/refund/itemclaimbalances/holdstates; notmerelyimports/helperreturns. Rewardannouncements onlyaftercommittedmoney, correctpendinglabels, noIDs/exactpositions, harmlesscosmeticsandfailureisolation.
- Exact24auctionlotsnativeprepareanddeliveredreadback, Day14weaknessfix, fullcapacity/partialwrite/throw/block/resumeownerclaim/revision/catalogbinding. Bidding21:30exactcutoff, settlement22:00exact, legacytimingmigration, noextensionorautomatedDay25.
- Phone/iPadandPC/controllerforms/HUD/compasslabels/multiplelicenses/cancel/doubletap/movingaway/fullinventory/grace/claim. Ifdevicesunavailable, delivera concretechecklistandmarkunqualified; neverfabricateclientPASS.

### L. Final integrated checks and release gates

1. Run meaningful existing checks for all changed components: core, gameplay,
   runtime, bank, compatibility, strict typecheck, packaging and distribution.
   Use the prepared dependency archive/wrappers; do not silently upgrade pinned SDKs.
2. Resolve current failures rather than relying on historical pass counts. The earlier bounty timing assertion failure is historical; newest finance snapshot
   reports535corePASS. Do not rerun a fix blindly; verify current hashes/results.
3. Run disposable native integrated scenarios: custody, cold restart, partial
   writes, refunds, cap-limited claims, GC/churn and recovery. Record exact source,
   bundle, image/world fixture identities and raw receipts. No synthetic dispatch
   presented as native execution.
4. Selected A+Cfocused prototype measured worst p9553.3ms/max56ms; development
   integration was approved. This is NOT a current integrated benchmark. Original
   release targets remain p95<=25ms/max<=50ms, notifications<=10ms, no watchdogs.
   If missed, report the gate failure and obtain explicit disposition; do not
   silently relax it or endlessly profile.
5. Profile integrated idle/burst/churn: transaction/tick latency, memory, property
   bytes/count, container/block reads, scans, scheduler and display work. Consider
   bank-state caching and duplicate portable scans only with measured benefit.
   Preserve fresh touched-container checks, invalidation/full reconciliation,
   offhand protection, retry/grave HUD behavior and fast boundary protection.
6. Another optimization round requires a specific measured remaining bottleneck
   and meaningful expected gain. No new broad mask search. The6000second
   profiling cap is campaign-specific, NOT a feature-test allowance; capability
   tests have their own4957.79absolute cap; consult the live cumulative budget ledger;
   inspect the authoritative ledger, locks and reservation rules. Obtain required
   scoped resource approval rather than resetting ledgers or reusing a campaign ID.
7. Verify stopped-server paired backup of world+exact packs/config/identity files,
   hashes, archive integrity and disposable restoration. Test failed stop/copy/
   low-space/hash cases without deleting a good restore point. No live stop here.
8. Phone/iPad: readable long forms, touch keyboard, page/back/cancel, rapid taps,
   walking away, paired cards, tiers/columns, full storage, request fulfillment,
   lottery and exact item collection. Record Windows/controller/console connection
   and interaction gaps; do not claim certification without those clients.
9. Produce final immutable candidate hashes, test results, performance report,
   open limitations and release recommendation. Live rollout needs a separate
   concrete target/artifact/backup/rollback review; no deployment from this plan.

## 6. Execution discipline and required deliverables

- Use one writer per file and a frozen compatibility contract before parallel
  consumers. Shared engine/schema/financial_gameplay/teller/index/mock/runner
  integration stays with one named owner. Snapshot dirty state safely; inspect
  actual diffs/checks/denied actions before integration. Do not dispatch duplicate
  tasks because a status poll timed out. Stop dispatch on quota/auth failures.
- Changes within approved completion scope proceed under existing approvals.
  Significant new architecture, unsupported capability substitutes or changed
  low-funding gameplay policy require concrete review and user decision. Do not
  stall independent work while waiting for a decision affecting another package.
- Highest risk: native custody, shared-root/replay correctness, paid compass
  issuance, PvP provenance, Phoenix/KO and recovery. Moderate: UI and scheduler
  routing; map/native-client constraints remain qualification uncertainties.
- Do not promise a calendar ETA before native blockers are known. Report accepted
  work packages with evidence and next steps, not progress by file counts.

Deliver these in a dedicated final-execution review directory:

1. REMAINING_WORK_STATUS.md — every requirement A-K, status, source/test evidence,
   exclusive owner, missing behavior and next acceptance; no omitted map/bank work.
2. RULE_RECONCILIATION.md — active approved rules above, retired contradictions,
   exact operator setup/player flows and unresolved capability/funding decisions.
3. INTEGRATED_ACCEPTANCE_RESULTS.md plus machine-readable results/raw receipts —
   exact executed tests, failures, source/bundle/image/world hashes, native charges,
   all24reward status, crash/restart/custody results and client qualification matrix.
4. FINAL_PERFORMANCE_REPORT.md — integrated baseline, p50/p95/max/tick/memory/GC,
   matched improvements and honest original target status; no prototype inference.
5. RELEASE_READINESS.md — actual BP/RP/mcaddon/BDS artifacts and hashes, paired
   backup/restore proof, operator procedures, known limits and rollback plan.
6. Factual CODEX_HANDOFF checkpoint — active processes/workspaces, latest approval,
   verified completed work, unresolved blockers and next executable steps.

Required walkthrough: card activation; job-first/stall-first exclusive column;
paid upgrades; exact restock; request/full delivery/offline collection/expiry;
Daily/Mega purchase/draw/refund/offline credit; funded Treasury replenishment;
two paid simultaneous hunts/compasses/grace/expiry/death; lawful PvP/counterkill;
2v2disconnect/solo payout/Elo/KO; powers/Phoenix; exact auction claim; all16milestones;
new-day wealth; populated map behavior; crash/ambiguous native recovery.

Report completion only when the requested integrated behavior and required checks
are actually finished. Otherwise deliver a named candidate with explicit native,
client, funding or performance blockers. No automatic live rollout or commit/push.
Only the primary orchestrator runs the completion hook when its overall assignment
is complete; delegated workers never do. Producing this plan is not finishing the
server implementation.

## 7. Sources and precedence

This file aggregates the following plans; preserve them as historical inputs:

- `reviews/manual-bank-setup-2026-10-25/GEMINI_REMAINING_IMPLEMENTATION_PLAN.md`
- `reviews/colosseum-fix-implementation-2026-10-26/GEMINI_REMAINING_IMPLEMENTATION_HANDOFF.md`

Read their original specification/reference sets as needed, particularly:

- COMBINED_IMPLEMENTATION_PLAN.md, ALL_SYSTEMS_RELEASE_PLAN.md,
  PLAYER_STORAGE_COLUMNS_AND_FINAL_OPTIMIZATION.md, PAID_CAPACITY_PROGRESSION.md,
  TELLER_ACTIVATION_AND_ASSIGNMENT.md, BANK_ECONOMY_ACCEPTANCE_CASES.md,
  ARGON_ACCEPTED_FIXES_AND_INVESTIGATIONS.md, DAILY_WEALTH_ANNOUNCEMENT.md and
  AUCTION_UI_AND_REWARDS_DELIVERY.md under reviews/manual-bank-setup-2026-10-25/.
- reviews/colosseum-fix-implementation-2026-10-26/FINANCE_ITEM_INTEGRATION_CONTRACT.md,
  COMPLETION_USER_DECISIONS.json, COMPLETION_PLAN.md, DIRECT_CODEX_RESOLUTION.md,
  GEMINI_HANDOFF_CHECKPOINT.json, NATIVE_CAPABILITY_BUDGET_APPROVAL.json,
  NATIVE_CAPABILITY_RESULT.json and handoff-verification/.
- reviews/colosseum-bounty-review-2026-10-25/GEMINI_FULL_IMPLEMENTATION_PLAN.md.
- server-addons/economy/docs/AUCTION_HOUSE_SPECIFICATION.md,
  MAP_AND_LOTTERY_HANDOFF.md and structures/SURVEY_64_MAPS.md.
- reviews/storage-native-profiling-2026-10-26/DEVELOPMENT_INTEGRATION_APPROVAL.md
  and frozen evidence-focused-v1/.

Latest explicit user decisions govern over historical examples. This aggregation
uses the newer finance handoff's detailed combat/lottery rules and native evidence,
and retains the other plan's bank/market/requests/map scope. Actual new source
changes and receipts may advance implementation status, not silently change rules.

### Confirmed Phoenix/Totem order — 2026-10-27

A held Totem of Undying takes priority over Phoenix Defiance in wilderness combat. Let vanilla consume the held totem; preserve the Phoenix charge and streak. Phoenix may intercept a later fatal hit after no totem remains. This does not enable Phoenix inside rated arena matches. Native observation confirms totem resolution follows the pre-hurt callback; durable Phoenix recovery remains a separate implementation/verification requirement.

Native capability budget amendment2026-10-27: the user approved300additional seconds on the existing campaign ledger, raising the absolute cumulative cap from4657.79to4957.79seconds. The original approval/run figures above remain historical; consult the live ledger before every run. No live-world operations are authorized.

Arena isolation reconfirmed2026-10-27: arena admission, KOs, wins/losses, disconnect settlement and return must preserve wilderness current/best streak, Slayer totals and unspent Phoenix state. Wilderness streak powers never apply during rated staging/ACTIVE/GG/return; arena results produce no wilderness on-kill rewards. Totem-first is a wilderness rule and does not permit Phoenix to bypass arena KO protection.

### Latest Phoenix crash policy and native budget — 2026-10-27

The user explicitly chose **treat an uncertain Phoenix charge as spent**, superseding the proposed operator-review hold. An interrupted same-life/same-ascension arming lease retires the charge without resetting wilderness streak or granting another heal. Notify its owner privately. Totem remains first; successful Phoenix sets four hearts, once per streak, never in rated arena. The user also approved300more disposable native test seconds for Phoenix/effect ownership/arena damage: cumulative cap5257.79on the existing ledger; no live-world changes.

### Confirmed normal-gear, no-effects rated arena — 2026-10-27

Players use their own inventory/weapons/armor with normal durability wear. The user explicitly requires existing status effects to **expire before entry**; do not clear them or reconstruct them afterward. Reject effect-bearing admission and recheck staging. Block new status-effect grants and potion/golden-apple use throughout staging/ACTIVE/GG/return. Wilderness streaks, best streak, Slayer totals and Phoenix charges are preserved; wilderness powers never apply. Native zero-loss KO qualification is for this no-effects rule, superseding the earlier proposal to support active Absorption in rated matches. Unexpected surviving effects must fence play and preserve/refund stakes safely rather than infer a KO.

### Latest arena consumables clarification — 2026-10-27 (supersedes no-effects-during-play proposal)

The user clarified: require existing effects to expire **before entry**, then allow players to activate golden apples, potions and other inventory items during the match. Do not block their legitimate status effects during ACTIVE play. Own inventory/weapons/armor and normal wear remain; wilderness streak powers including Phoenix remain suppressed and arena results never alter wilderness streaks. Absorption-aware zero-loss KO support is consequently still required; admission-only cleanliness does not qualify it. No-effects-throughout-match restrictions above are superseded and were removed before deployment.

### Final confirmed arena effect policy — 2026-10-27

The user explicitly accepted the recommendation to **allow normal effects carried into the arena as well as effects from consumables used during play**. This supersedes the earlier expiry-before-entry restriction; remove the wait and never erase ordinary external potion effects. Only our custom wilderness killstreak powers/Phoenix are disabled inside the arena; preserve wilderness progression, charges and statistics through arena results. Own inventory/gear and normal wear remain. Track both red health and actual remaining golden absorption hearts; neither amplifier maximums nor red health alone proves a knockout. Native arena qualification remains closed until this is verified.


### Phoenix Absorption policy — user approved2026-10-27

While an Absorption effect is active, vanilla resolves damage, golden hearts and held Totems. Phoenix waits; no pre-hit Phoenix spending, guessed lethality or combat fence from unknown remaining golden hearts. After Absorption ends, an eligible unused Phoenix can intercept a later lethal hit normally. An actual death still resets wilderness streak/eligibility through confirmed death processing. Arena continues to suppress Phoenix. This supersedes the older requirement to classify remaining golden hearts for Phoenix interception.
