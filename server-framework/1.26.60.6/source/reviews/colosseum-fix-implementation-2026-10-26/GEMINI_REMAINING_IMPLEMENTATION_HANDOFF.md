# Gemini handoff: finish finance, bounties, hunting, arena, lotteries and auction integration

Prepared 2026-10-26, America/Los_Angeles. **This is a completion assignment, not a finished implementation or deployment approval.** User explicitly requested that all remaining work be packaged for Gemini. Codex stopped feature implementation to make this handoff. Preserve all existing dirty/untracked work; do not restart the project or overwrite another chat's files.

## 1. Read first and establish live state

Repository: `/Users/lucasraicu/Downloads/minecraft-seed-searcher`.

Read `AGENTS.md`, `CODEX_HANDOFF.md`, this document, and:

- `reviews/colosseum-fix-implementation-2026-10-26/COMPLETION_USER_DECISIONS.json` — historical fields are corrected at handoff; THIS document's latest-rule section resolves older contradictions.
- `reviews/colosseum-fix-implementation-2026-10-26/COMPLETION_PLAN.md` and `DIRECT_CODEX_RESOLUTION.md` — earlier architecture/recovery evidence, not latest gameplay rules.
- `reviews/colosseum-bounty-review-2026-10-25/GEMINI_FULL_IMPLEMENTATION_PLAN.md` — original whole expansion. Apply the explicit supersessions below.
- `reviews/manual-bank-setup-2026-10-25/AUCTION_CHAT_OWNERSHIP_HANDOFF.md`, `AUCTION_UI_AND_REWARDS_DELIVERY.md`.
- `reviews/colosseum-fix-implementation-2026-10-26/FINANCE_ITEM_INTEGRATION_CONTRACT.md`.
- `reviews/storage-native-profiling-2026-10-26/DEVELOPMENT_INTEGRATION_APPROVAL.md`.
- `reviews/colosseum-fix-implementation-2026-10-26/GEMINI_HANDOFF_CHECKPOINT.json` — exact source hashes and verification/native receipts captured for this handoff.

Inspect actual Git status, active processes, existing tests and native budget before changing anything. Do not trust old handoff statements saying all11issues are fixed or that every native capability passed. Git is extensively dirty with contributions from both chats. No reset/stash/clean/revert/automatic commit/push. Never expose credentials.

### Ownership

This finance/bounty assignment is the **sole shared integration owner** for `src/core/engine.ts`, `storage.ts`, `ledger.ts`, `types.ts`, `cow_storage.ts`, `auction_calendar.ts`, `financial_state.ts`, `financial_gateway.ts`, `fee_router.ts`, finance service modules, shared teller/platform/index/command wiring and shared schema/test-runner integration.

The other chat owns Auction **presentation and reward preparation only**: `src/core/crown_rewards.ts`, `src/runtime/crown_items.ts`, `src/gameplay/crown_auction_ui.ts`, their dedicated tests/assets/probe. Its current modules are already available. Read and consume them; coordinate any requested changes through a concrete brief. Do not allow both chats/workers to edit the same file. A native weakness-potion failure has been found; ownership must be explicitly handed over or the item owner must fix it before modifying its file.

Do not broaden this task into redoing world seed searches, bank geometry, native storage optimization experiments, or unrelated map work. Existing combined-bank/Auction scope is preserved, but this handoff enumerates the work this chat was carrying. Do not claim unrelated Special Requests/storage-column/map features completed merely because the expansion is finished.

## Quick execution checklist

- Audit and complete the shared financial gateway and versioned service schemas.
- Replace free single-target acceptance with atomic **2-coin, multi-target compass issuance**.
- Finish two-session bounty lifecycle, grace shutdown, accepted-hunter PvP and death attribution.
- Connect the arena to real financial admission/results with native player/account identity mapping.
- Consume persisted powers, trophy and recovery obligations through verified native effects/custody.
- Complete lottery, auction, teller, board, notification and operator setup integration.
- Fix and rerun the prepared native probe within its remaining approved budget.
- Run stable-source regressions, native/device acceptance and final packaging; report release blockers honestly.

## 2. Latest confirmed rules — supersede all older variants

### Currency, Treasury, fees and reward delivery

- Coins are safe whole integers;1diamond backs10coins. One authoritative financial COW root must count accounts, all escrows/public reserves, protected claims and cumulative historical burns exactly once.
- Canonical free Treasury hold is **`royal:free`**. Startup migration merges historical `royal_treasury` without minting or double-counting. Keep the immutable issuance/custody audit.
- **No future fee overflow burns:** Sunday–Friday eligible commercial fees and Daily ticket revenue fill current Daily funding up to100coins; further receipts replenish the uncapped Royal Treasury. **Saturday commercial fees go entirely to Treasury.** Existing historical burns stay burned; do not resurrect their backing as spendable currency.
- Mega ticket payments remain fully protected refundable liabilities until quorum is decided; only successful-draw receipts become available Treasury revenue. Refund protection can exceed the200coin prize and cannot be spent on other events.
- Civic Rampage funds50coins; wilderness Ascension base reward200coins; Mega prize200coins. These need real reserved Treasury backing, not synthetic coins.
- The earlier10000coin/1000diamond Treasury was a funding proposal, not proof that physical diamonds are installed. A larger final seed was not selected. Never automatically initialize an unfunded Treasury or issue the older genesis backing twice.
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

## 3. Existing source to preserve and complete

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

## 4. Verified state and native evidence

Latest observed pre-handoff results (refresh from checkpoint; tests are not native proof): core535passing; gameplay351passing; strict typecheckPASS at its recorded snapshot. Earlier runtime184/bank136 and historical full-suite counts are stale until rerun against current integration. A fresh typecheck/core/gameplay handoff run is captured separately in the checkpoint.

The latest target-bound2cautomatic/multi-compass request has **not** been implemented or tested. No custom hunting-compass item has been added yet. Current assets still do not satisfy that request.

Native artifacts:

- `server-addons/economy/tools/bedrock/combat_finance_capability_probe.js`.
- `reviews/colosseum-fix-implementation-2026-10-26/native_capability_bundle.js`, `NATIVE_CAPABILITY_BUILD.json` (frozen tested bundle/source hashes).
- `NATIVE_CAPABILITY_ATTEMPT1.json`, `NATIVE_CAPABILITY_RESULT.json` — first real run **FAIL**, not overallPASS.
- `native_capability_check.py`, `NATIVE_CAPABILITY_BUDGET_APPROVAL.json`.

First BDS run verified actual simulated-player diamond deposits, backed Treasury replenishment, native COW property/lottery account settlement and cold object reload. It successfully prepared23of24auction lots, **including physical bundles**. Day14failed weakness potion resolution: `InvalidPotionEffectTypeError: PotionEffectType <weakness> does not exist. Prefer to use MinecraftPotionEffectTypes enum.` Item owner must fix native identifiers/effect inspection and preserve exact standard weakness semantics.

The run then failed while setting a dynamic property on an ordinary stackable compass used as a **probe inventory marker**: `UnsupportedFunctionalityError: Cannot set dynamic properties on stackable items.` Actual native KO, death prevention, inventory retention and biome tests were **not reached**. Correct marker to a non-stackable supported item, then continue. For the actual product compass, qualify a dedicated non-stackable custom item (max_stack_size1) or another approved exact target-bound representation; never pretend ordinary compass dynamic properties work.

### Native budget and safety

User explicitly approved300additional seconds on the same existing ledger for this prepared capability assignment. Baseline4357.79seconds; absolute cap **4657.79**. First run charged15.93; current used **4373.72**, remaining **284.07** at handoff. Verify live ledger before reserving/executing. Ledger:

`/Users/lucasraicu/Downloads/minecraft-all-systems-qualification-20261025/budget.json`

Campaign`combat-finance-capabilities-2026-10-26`; pinned image`bedrock-verification-poc:1.26.52.3`, IDprefix`cf479afd0ab8`. Runs are isolated, marked outside-Git scratch worlds,60secondmaximum per current wrapper, global BDS lock, CPU/memory bounds, same cumulative ledger. Do not reset usage, silently borrow storage-study allowance, create a fresh budget, change accounts or expand the cap. If more is required, prepare the exact next probe and request approval.

Docker was launched to restore native-check availability. At handoff no containers are running. No live world was deployed/edited. Preserve prior scratch/receipt logs; runner must not overwrite an earlier attempt without archiving it. Pinned base-level hash and tested bundle source are in artifacts. Real clients are absent: do not claim mobile/console/PC or authenticated session/device qualification from simulated players.

## 5. Complete these work packages in order

### A. Financial correctness and schema hardening (high risk)

1. Reconcile exact working tree/hash and shared ownership. Freeze a compatibility contract for other agents before coding. RetainCOWintent-before-native/final-after-native protocol; do not insert accidental four-publication transactions.
2. Audit new gateway for same-engine multi-instance/reentrancy, stale snapshot/revision conflicts, payload schema/version/unknown fields, aggregate numeric overflow, safe cursor keys, cloned draft escape, account cap/protected claim correctness and root-publication ambiguity. Generic `read<T>` casting is not deep domain validation. Validate every saved service record before admitting financial actions.
3. Financial transitions must update domain metadata, account coins, escrow, claims and replay receipts atomically. No money in recovery markers, player lore, module globals or a second gameplay dynamic-property root. Claims/offline payouts count exactly once in server wealth; public Treasury is not player wealth.
4. Implement paid multi-target hunt + exact compass issuance with preflight capacity, stable licenseID, persisted pre-native intent, confirmed delivery/fee routing and ambiguity handling. Repeated same request returns original receipt; retry/old episode cannot grant another item. Reserve actual future commitments without imposing an unapproved global gameplay restriction; document low-funding alert/shortage handling.
5. Audit fee router coverage: withdraw, sales fractional carry, stall/open/upgrade/request fees, arena house cut, bounty fees, paid hunts and Daily tickets. Update obsolete pure-policy burn consumers; preserve historical burns and grandfathered funded liabilities. Make returned receipts describe actual Treasury funding rather than a fictitious burned amount.
6. Harden native Royal replenishment partial/remove-then-throw/final-failure/actor-sequence recovery. Audit operator permissions at every native entrypoint; UI/script data cannot impersonate an operator or mint backing.
7. Bound/gccompleted holds/cursors/notices/trophies/history without losing replay protection. Current8192service-record ceiling is a defensive stop, not a retention strategy. Receipt retirement must not make a prior operation executable again.

### B. Bounty lifecycle, accepted-hunt PvP and death producers (high risk)

1. Replace singleton hunt representation with per-hunter/per-target/per-bounty-episode licenses; update `isAcceptedHunter`, policy, UI, tags, counterkills and all tests. Natural death/respawn retains the appropriate target episode and posted principal; completed episode revokes all associated hunter permissions/compasses.
2. Finish two-session timing with exact first-cutoff/midnight/final-cutoff/DST boundaries. Maintain independent player contribution deadlines and civic episode ownership. Add actual UI dates/countdown/grace status; no fabricated “Chicago” label on a UTC ISO time.
3. Enforce all unauthorized player damage paths, including projectile owners, retained arrows, tridents, splash/lingering effects, explosion/fire/secondary damage and cross-zone shots. Current handler checks direct `damagingEntity.typeId==='minecraft:player'`; that alone is not full PvP protection. Qualify native provenance and report uncontrollable paths. Do not cancel natural damage globally.
4. Preserve10second valid hunter environmental attribution through native event order and correct target incarnation. Current tags/retaliation are in-memory; design conservative shutdown/reconnect/restart semantics and durable pending death proof. Do not classify a sanctioned cliff kill as a natural refund event.
5. Fix death-capture lifecycle edge cases: direct `wildernessDeath` non-bounty deaths can advance the victim life sequence without a corresponding gateway replay cursor; do not demand contiguous financial request nonces equal every native life count. Pending markers must be persisted/acknowledged idempotently without blocking unrelated due settlements forever.
6. Current pending-death resolution can be poisoned by mixed expired/live contributions: `settleExpired` skips a pending target, while kill resolution rejects an expired contribution. Resolve deadline/kill ordering atomically using captured event time; pay live eligible principal and settle unrelated expired ownership without a permanent loop. Test offline recovery and exact cutoff races.
7. Counterkill and eligible mutual-bounty cases need explicit deterministic ordering: avoid treating every dead accepted hunter as a counterkill when both players were wanted. Use the recorded initiating/retaliation relationship. Preserve wanted bounty, transfermin5once, heal6only after confirmed outcome, revoke the dead hunter's licenses and reset victim streak correctly.
8. Apply native death/disconnect rules conservatively. Native logout grave custody is still unproved; never clone offline inventory or announce a pending marker as execution. Use existing Grave vendor protocol/qualified death path or report unsupported behavior and obtain a fallback decision.
9. Add measured bounded event indexes: avoid scanning every account/hold on every pre-hurt/player/tick. Persist definitions; cache validated immutable indexes by committed revision, not stale arbitrary mutable globals.

### C. Compass item, removal and HUD (high risk)

1. Add a dedicated BP item and RP texture/name/icon with maxstack1 and exact target identity. Prefer the approved HUD fallback; a compass-shaped item need not lie about native needle targeting. Use appropriate custom asset workflow; preserve existing bank-card/RP assets.
2. Qualify dynamic properties, inventory lock/drop/container/hopper/crafting/offhand restrictions. Mark item nontransferable/owner-bound. Remove only this system's generated compasses, never players' unrelated vanilla compasses. Duplicates/forged items cannot activate a second entitlement.
3. Hunter death revokes all their licenses immediately. Delete from native inventory/equipment before safe drop/grave transfer where supported; on respawn/login/container observation remove stale physical remnants. Do not duplicate a deleted compass because another client/instance retains a copy. Bounty claimed/final expiry revokes only that target episode across all hunters.
4. Holding each of multiple compasses selects its exact licensed target.30/5second sampling, approximate distance/direction/biome/age, offline/dimension/grace status, HUD priority, batched target query/sample caching. Current HUD uses any vanilla compass and one singleton entitlement; this does not satisfy the final request.
5. Remove separate paid tracker menu and old free-accept copy. Display2coins includes compass; full inventory/no coins/paused hunt/stale target errors before charging. Real callback and native delivery tests, not just fake item text.

### D. Arena integration and native protection (high risk)

1. Finish surveyed commissioned arena placement/config (dimension, bounds, valid safe return/spectator/fighter spawns). No sample coordinates enabled by default. Add authenticated operator setup/validation; do not fabricate a surveyed arena origin.
2. Bind financial accountIDs to native player entityIDs explicitly. Pure finance currently stores participants as accountIDs; runtime uses native entityIDs. Do not pass either unconverted, or disconnect/KO/claims will target the wrong identity.
3. Provide real `ArenaAdmissionPort` to `setFinancialCombatPort`: qualified players, queue matching/preformed/solo2v2, atomic original stake reservation, revalidation immediately before staging/ACTIVE, native placement, frozen ratings, outcome receipts and shared-root settlement. If native staging fails after reservation, persist a safe refund/cancellation instead of a fake queue success.
4. Persist/derive arena match lifecycle across crashes. Current code cancels reserved queued matches on restart but financial record is not updated with runtimeACTIVE/GGprogress/outcome. Never refund a previously committed win or silently forfeit an unfinished match. Resolve final outcome once; protect GG/writable queue/session incarnation.
5. Keep arena active through wilderness grace. Natural damage/cross-boundary/projectile/outsider/teammate behavior must match registered match state; no world-wide default safe rectangle.
6. Rerun real player native KO/nonlethal/no-double-damage/inventory/equipment tests, including armor/absorption/totems/Phoenix ordering and subsequent same-tick lethal effects. Ordinary gear wear is permitted; remove production no-wear snapshot/restoration paths/copy claims. Do not preserve dangerous raw-damage assumptions if native evidence disproves them.
7. Final purses/refunds/Elo/offline disconnects need production-entrypoint tests for all modes/tiers and actual bank effects. Arena never alters wilderness stats, including natural-looking arena falls, GG deaths or disconnects.

### E. Powers, target/hunter abilities and trophy delivery (high risk)

1. Persist authoritative streak/Phoenix use/cooldowns/Hall entitlements in financial service records or versioned nonmonetary root metadata committed consistently; runtime caches consume it. Current `combat:effect:*` records are written but not consumed. Do not claim effects exist because a pure helper returns them.
2. Add idempotent effect pump with meaningful TTL/session guard, owner-aware potion precedence and native after-commit execution. Retrying a cosmetic cannot replaymoney or restore a spentPhoenixcharge. Arena suppression must preserve unrelated external effects.
3. Wire actual lethal Phoenix interception with durable consumed-state recovery before rearm; native fatal/totem ordering must be qualified. Protect from multiple same-tick callback reentry. Test death canceled =>no bounty/streak/grave payout.
4. Finish heartbeat/adrenaline/counterheal/radar/qualified crit/target-only trail; report Silent Stalker/client-selective particle limitations honestly and obtain a replacement decision if unsupported.
5. Deliver poster head/trophies, Hall presentation and player cosmetics via exact durable claims/native custody. Current `trophy:*`/Hall records are only data. Bound particle/sound counts and protect privacy; no public precise coordinates or accountIDs.

### F. Lottery, auction, tellers, boards and notices (medium/high risk)

1. Audit Daily/Mega service state validation/replay, stale form round identity, civil-datequota, waiting-entrycap, cap-blocked/refund recovery, fixed winner entropy and outage catchup. Current formulas use bounded random rejection sampling; verify unbiased behavior and no rerollafterambiguouspublication.
2. Correct startup/open/subscription retry after bankcommissioning/maintenance. One failing subsystem must not stop every other scheduler/claim/notice pump. Current single tryblock can starve bountyexpiry/auction notices after one error; split bounded independent recovery without swallowing faults.
3. Pending reward claims need periodic/relogin retry and accurateupdated pending/private status. Notifications are at-most-once **attempts**, not proof of client receipt; do not falsely promise exactly-once delivery. Current live reward inbox may remain unread and repeat at next login despite immediate private message; define/implement honest deduplication.
4. Bind other chat's Auction menu/item modules to authoritative finance contract and exact catalog receipts. Gate unsupported Day14untilnativefixed;23other lots' preparationPASSdoes not certify full delivery. Review unconditional`nativeQualified:true` in current adapter and prove its actual readback/capacity/session/custody checks.
5. Finish operator24-daycalendar setup, hard21:30close/22:00settlement, daily selector/noautomaticcalendarrestart, oldOPENstate migration and public auction winner/reward notice. No bids on unsupported/unqualified lots.
6. Tellers/card/registered wallboard dispatch must reach correct services: lottery menu/auction/bounty/wealth rather than all terminals going to `openTerminalLeaderboard`. Keep card activation/replacement/proximity/session guards, server account identity, no lossy reward issue. Do not allow caller-supplied claim ownership or a remote command to bypass teller-only itemdelivery.
7. Reconcile all player copy/docs/policy registries. Old master/JSONfields still contain20:30rollover, max2Daily, burnoverflow, unlimitedTreasury, freehunts, separate2ctracker and zeroarmorwear. Preserve historical evidence but make active instructions unambiguous.

## 6. Parallel Gemini execution plan and permission requirements

Use Gemini **High reasoning**, with one orchestrator and **up to4implementationworkers concurrently**, organized by useful independent work. Do not recursively spawn uncontrolled agents. The user requested a full Gemini handoff, not permission bypasses. Follow local AGENTS implementation/approval rules; existing completion scope is approved, but consequential unsupported alternatives still require a concrete user decision.

Suggested waves:

1. **Contracts/self-audit first:** Orchestrator freezes account/entitymapping, canonical holdschema, multi-targetlicense/issuance lifecycle, boundedsavedstate, PvPprovenance and arena/result/custody ports. Independently critique significant changes atHighreasoning; resolve with code/tests rather than accepting every opinion. Preserve prior critiques; avoid a large rewrite without evidence.
2. **Parallel wave1:** Finance worker owns sharedcore financial/schema/engine/auction modules and transactiontests. Bounty/huntworker owns`combat_services.ts`,`pvp_policy.ts`and coretests. Nativeworker owns scoped capabilityprobe/qualificationtests/assets newly assigned, read-only finance. Runtimeworker owns combat runtime/lifecycle and runtime tests. Interfaces frozen before overlapping dependencies; no two workers own`engine.ts`or`financial_gameplay.ts`.
3. **Integration wave2:** One designatedworker/orchestrator owns shared`financial_gameplay.ts`,`combat_integration.ts`,`index.ts`,`chat_and_commands.ts`,`teller_ui.ts`and sharedmocks. UI/itemowner continues only its exact agreedfiles. Lotteryworker can own`lottery_services.ts`and its tests independently. Reviewscope/drift before integration.
4. **Qualification wave3:** Independent audit of money/native/replay and whole-worldPvP policy; representative faults/restarts/partialdelivery; stable-source alltests, packageverification and deviceacceptance. Orchestrator reports actualpassed/failed/unsupportedcapabilities and remainingreleasegates.

If using `antigravity-workers`, every implementation submission needs explicit task-scoped native read/search, owned-file edit, approved exact command argv, real dependency/setup preflight commands also in allowlist, owned generated outputs, isolation preserving dirty changes, memory/output/resource bounds, independent checks and Highreasoning. No read-only codingworker/tool-free proposal substitute. Research stays boundedread-only. No rawunrestrictedpermissions,`--dangerously-skip-permissions`,merge/push/deploymentorworkercompletionhook. Diagnose scoped setup failures, poll the original task toterminal, inspectdeniedactions/actualpatch/checks. Sharedquota stillapplies; stopdispatchonquotaerror, noaccountrotation. A new handoff does not itself prove Geminiquota/auth readiness.

## 7. Required verification and acceptance matrix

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

### Release and artifacts

After checks pass on stable sources, rebuild the actual BP/RP, then run `validate:pack`, `package` and `verify:dist`. Verify required structures, the new compass item, textures, localization and source bundle inside the BP mcpack, BDS zip and nested mcaddon. Record source/artifact hashes and the identity of the tested sources. Do not deliver an older package after new code is integrated.

Original performance goals remain p95 <=25 ms, max <=50 ms and notification p95 <=10 ms. The selected prototype measured53.3/56ms and was approved for **development**, not release. Measure the integrated engine comparably under an approved budget. Do not reuse the prototype result as the current benchmark, weaken the workload/journal, or start another optimization campaign without approval.

No live deployment is authorized. Deliver a reviewable development package, migration and paired-backup instructions, recovery/rollback limits, actual automated/native/device evidence and remaining release blockers. Deployment needs a separate concrete user decision after the candidate is reviewable. No automatic commit or push.

## 8. Completion report required from Gemini

Provide:

1. Exact implemented features and changed paths, preserved work from the other chat, and any unsupported capability that remains unfinished.
2. The latest product-rule matrix with old policies explicitly retired; exact operator setup, player commands, teller/board flows, compass lifecycle and claim flows.
3. Actual discovered test counts/results and source hashes; native attempts, errors and cumulative budget; item capability receipts; device evidence or explicit unqualified gaps; current performance and release-gate status.
4. A reproducible walkthrough: operator commissioning/replenishment/calendar; Daily/Mega purchase/draw/refund; posting a bounty, accepting two paid hunts, receiving separate compasses, PvP permissions, grace, claims, expiry and hunter death; 2v2 disconnect/solo purse/Elo; exact auction item claim; restart and ambiguous native failure recovery.
5. Final artifact paths/hashes and deployment status. Say finished only when requested requirements are implemented and verified. Otherwise distinguish the prepared candidate from named native, client, funding or performance blockers. The old “all11fixed” report is not acceptance evidence.

The completion notification hook applies only to the primary orchestrator when its actual overall assignment is complete; workers must not run it. Creating this handoff does not complete the game implementation.
