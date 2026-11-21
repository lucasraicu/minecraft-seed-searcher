# Competitive survival + organized bank setup — 1.26.60.6

Status: IMPLEMENTATION APPROVED — ACTIVE. The user explicitly instructed Codex to carry out this plan, confirmed no Gemini workers, and established the full plan as the persistent goal. Codex performs all implementation and critique. The selected native allowance is recorded in NATIVE_APPROVAL.json; manual fixtures, real-client acceptance, source-bound verification and the reviewed paired deployment remain completion requirements. Later explicit decisions below supersede the original guide.

Implementation order: **baseline and capability checks → organized bank setup → combat/schedule/funding → teams and weekly awards → shared arena modes → shelves → packs and shop menus → integrated qualification and rollout**. Use existing ledger, recovery, calendar, inventory, forms and arena lifecycle. No parallel replacement framework.

## Scope and verified baseline

Implement the 19-section competitive-survival guide in `server-framework/1.26.60.6`, preserving existing accounts, claims, inventory, stock, contracts and recovery obligations. All implementation paths below are relative to its `source/server-addons/` directory unless stated otherwise. Leave the old version and legacy root addon source alone.

Reviewed input: root `docs/server/COMPETITIVE_SURVIVAL_COMPLETE_GUIDE.md`, SHA256 `73c68ef30f027c4175e28654fa859871e38912b95b07193353e553d9e3e995b7`. Later explicit decisions recorded here override that input. At approval, publish the reconciled guide into the new version's `source/docs/server/` directory so future work does not depend on stale copied design notes.

## Review findings and current source boundary

- The 26.60 engine migration is complete, including recorded iPad join/admin acceptance. Read-only process inspection showed `minecraft-framework-1.26.60.6-test-20261028` running. This planning task has not mutated the server.
- The latest handoff records economy **1.2.2**, retaining the teller fix, wall screens and facade cleanup. Its bank template hash is `5485c52236f2f4f0a48471539e24ed97a400f2f7652ef1b739bffcab57eb5f84`. It reports commissioning/storage/protection readiness incomplete. Historical tests and migration `packages/selected` 1.1.0 do not prove current bank readiness. Recheck actual source, installed hashes and world state before implementation; preserve concurrent changes.
- `core/combat_services.ts:wildernessDeath` currently couples progression to funded, accepted bounty kills; the implementation uses 50 civic / 200 Ascension and a 250/200 reserve at hunt acceptance. New ordinary PvP, independent progression, 25/50/100 rewards and first-kill funding need coordinated transitions, not global number replacements.
- `core/bounty_engine.ts:calculateBountySchedule` already has two sessions, but at 21:30. `core/auction_calendar.ts` closes bidding at 21:30 and settles at 22:00. Reuse `core/lottery_schedule.ts` Chicago/DST calculations for the new shared schedule.
- `gameplay/verified_wealth_snapshot.ts` already counts offline accounts, available coins, pending earnings and own-funded request holds. Keep that metric.
- `core/types.ts:LotRecord` models one escrowed item lot. Packs require multi-component custody and recovery, not just a different menu.
- Existing code provides storage-column, recovery, financial gateway, arena, form and qualification infrastructure. The migration did not implement the new teams/crowns/shelf/pack design.

### Bank setup plan review and incorporation

Reviewed [organized bank setup plan](../bank-service-readiness-2026-10-28/FINISH_SETUP_PLAN.md), SHA256 `1fbe40fdb695c0c478c80aa57a3f733e696dc8a1ba3fd4739bb59475bae3bba8`. Its approved division of work is retained: Codex builds/labels/commissions upstairs; user places downstairs counters and shelves; Codex provides their linking tool. This is phase 2 below, not a separate competing implementation.

The plan is sound with these concrete requirements incorporated:

1. Prove that **20 contiguous four-pair bays** fit. The existing dispersed 60-market-pair layout is not proof of space for 80 grouped pairs. Produce a numbered floor plan and refuse obstructed/occupied locations. A measured fit failure requires a revised preview, not an unapproved bank expansion.
2. Publish both registry views from the same verified mapping: 60 market pairs plus 20 separate request pairs, 20 exclusive owner columns. Native 54-slot pairing and real protection acknowledgements must precede commissioning.
3. Make interrupted setup resumable by inspecting the per-pair journal and actual blocks. A verified completed empty pair may be reused; unknown/occupied/ambiguous state stays closed. Never delete or adopt goods merely to finish setup.
4. Add a bounded operator renovation mode for the approved downstairs fixture cells. Ordinary OP status/maintenance alone currently does not make manual placement possible; the mode must not expose customer storage or permit arbitrary bank demolition.
5. Build one counter/shelf binding interface. This bank phase owns stable stall/bay identities and menu routing; phase 6 adds real sample custody/rotation to it. No duplicate registrar or copied roster of stalls.
6. Keep teller/card commissioning independent of placing all 20 shelves. Until sample protection qualifies, linked shelves may route menus but raw insertion/swaps remain blocked.

No plan approval grants permission to overwrite unrelated work. If the separately approved setup work progresses first, inspect and reuse its actual result; do not run a second setup over it.

## Decisions explicitly made in this conversation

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
24. **Superseded by decision34.** The earlier no-death casual knockout requirement was investigated and failed native qualification. Do not implement its rejected prediction/floor/buffer prototypes.
25. FFA Leave Practice permits immediate safe exit even during combat, returning to the registered safe entrance. It must remove participation and block further arena damage before the deferred teleport; no intentional death or wilderness combat-log penalty for this supported exit. An eliminated/withdrawn participant cannot re-enter that same round; later rounds require fresh consent and available capacity.

26. All ranked 1v1/2v2, casual 1v1/2v2 and FFA use the **same existing arena**, with one exclusive active match/round. No separate FFA construction. This supersedes the guide’s separate-practice-area recommendation.
27. FFA starts a 30-second admission countdown once at least two players join; accept up to eight during countdown, then lock the roster when fighting begins. End when one fighter remains or after five minutes. At timeout, surviving fighters exit safely with no declared winner. Knockouts, withdrawals, boundary exits and disconnects stay out until that round ends. If fewer than two remain before start, do not start a fight; zero remaining active fighters means no winner.
28. Voluntary casual/FFA safe exit restores recorded admission health/hunger while retaining wear and consumed items. **Decision34 changes actual combat death to normal native respawn health/food and the ranked-style recovery contract.** Reject unsafe admission/invalid snapshots or outside combat obligations.
29. Casual queued withdrawal is immediate and safe. In 1v1 the remaining opponent wins; in 2v2 the remaining teammate continues alone. No death or monetary penalty; no re-entry into that match. Disconnect/boundary exit removes participation and preserves safe-return recovery rather than applying a wilderness departure punishment.
30. Use birch shelves directly above the barrel-looking counters, with owner labels above. Preserve the simple two-block shape and inward-facing ten-left/ten-right arrangement.
31. Show weekly winners through existing civic boards/screens, player labels and team menus. No additional decorative structures or collectible banner items in this release.
32. Bank setup responsibilities follow the incorporated plan: Codex builds 20 grouped/numbered/labeled upstairs bays; the user manually places 20 downstairs units; the operator links each to its stable numbered bay. Teller activation does not wait for those 20 units.

33. User explicitly permits spectator potions in ranked matches too, because effect provenance is unavailable. Direct spectator attacks remain blocked, spectators gain no participation or award rights, and countdown protection remains. Ranked outside-potion isolation is no longer a release requirement. Continue exhausting solutions for native shelf custody and safe casual knockouts before proposing alternatives.

34. User explicitly confirmed: **“Yes, apply actual deaths to casual and FFA.”** Casual1v1/2v2 and FFA now use native actual-death elimination and the ranked-style grave/XP/entrance-respawn plus personal-home-spawn restoration contract, without stakes, fee or ELO. Preserve legitimate gold hearts, armor, healing and Totems. A surviving Totem is not elimination. Keep immediate safe voluntary exits and safe disconnect/boundary withdrawal, no deliberate withdrawal deaths, no same-round re-entry, one arena and all selected countdown/timeout rules. Only voluntary safe exits restore entry health/hunger; actual deaths use normal respawn values. Explicitly disclose actual deaths before admission. See [approved amendment](PROPOSED_ACTUAL_DEATH_AMENDMENT.md).

35. User explicitly directs: **“keep the respawn at just outside the schematic's entryway. no block needed.”** Retain the automatic schematic-relative entryway return, transformed by placement/rotation. Do not add an independently selected respawn block or marker. Preserve safe-location verification, eliminated-player exclusion and restoration of the saved personal spawn after arena recovery. The existing admission interaction with the entrance floor does not require placing a new respawn marker.

36. User approved the40-stall/40-upstairs-bay amendment on2026-10-29, with an explicit override: **do not remove the five waiting chairs or their armrests yet**. All15cells remain untouched; no setup/demo action may remove them. User places/tests downstairs counters. Extend the original20stable bays/IDs with20new source-verified bays,160pairs/120market+40request, preserving old goods/ownership/paid rights. Source coordinate proposal and architecture are in PROPOSED_40_STALL_EXPANSION_AMENDMENT.md. Chair-retained crowd acceptance remains pending; the chair-removal40layout diagram is a conditional proposal only.

37. User explicitly approved **seven additional disposable native checks**, increasing the campaign count ceiling14→21 only. Keep per-run45seconds, campaign630additional charged seconds, aggregate7000and140cleanup reserve unchanged. NATIVE_APPROVAL.json records the exact approval. Do not interpret this as an unlimited budget.

38. User superseded the earlier numeric testing limits on2026-10-29: **“i approve as much test allowance and bedrock runs you need. keep testing until the whole goal is compeled”**. Necessary completion tests and disposable Bedrock checks are authorized. Record bounded batches and actual charges in NATIVE_APPROVAL.json/shared ledger; retain pinned image,4CPU/4GB/global lock/140second cleanup reserve and source-bound proof. Current batch54runs/2491.59campaign seconds/9000aggregate; arena maximum125seconds including shutdown for real30second countdown and eight-player death/recovery observations, other scopes45seconds. This approval does not authorize unrelated experiments or automatic live deployment. Stop each matching scope after PASS unless source changes, a failure or unresolved coverage warrants another check. Earlier numeric grants below remain historical, superseded by this decision and the authoritative ledger.

## Setup inputs and technical gates

There are no unanswered gameplay questions in this plan. The following are explicit implementation/commissioning steps, not assumed values:

- Survey and preview upstairs bay coordinates, downstairs fixture clearance and label height against the actual current template. User places the agreed birch fixtures; do not invent their occupied-world coordinates.
- User registers and stocks the dedicated staff chest through the setup tool. Validate exact identity, contents and protection before enabling automatic refills.
- Reuse the registered arena bounds/entrance, then survey up to eight safe FFA starting positions within that arena. Fail setup if they cannot fit safely; do not create another arena or move the existing one automatically.
- Prove native actual-death/absorption/Totem recovery for every format, spectator direct-attack protection, shelf custody/protection and exact potion metadata. Decisions33/34 supersede the earlier isolation/no-death gates. Report failed native capability and seek a specific amendment; do not add a large workaround or silently alter the chosen gameplay.
- The full implementation and disclosed combined native allowance were approved by the instruction to carry out this plan. No run is charged to leftover migration capacity. Coordinate-specific world changes, actual client acceptance and reviewed paired deployment retain their gates.

## Keep the implementation small

- One authoritative team roster, one death-credit decision, one evening settlement entry point and one composed player label. Do not add competing listeners that independently decide damage, scores or payments.
- Extend the existing financial gateway, storage/recovery mechanisms and qualified item delivery. Do not introduce a second ledger, generic rules framework, external database, plugin system or new frontend framework.
- Keep ordinary listings and packs in one purchase path after bounded schema normalization. Avoid maintaining two separate marketplaces. Existing persisted single-item listings must remain readable.
- Add cohesive modules only where there is genuinely new ownership: teams, weekly competition, storefront samples and the evening coordinator. Exact module splitting follows existing boundaries, not one file/service per menu button.
- Use actual sale/death/roster events and bounded timers. No per-tick scans of every account, inventory, listing or offline team. Shelf rotation examines only registered loaded fixtures; a delayed/unloaded shelf must not mint or lose samples.
- No presets, analytics dashboard, pin-two/rotate-third, territory conquest, shared team bank/home, new skins/capes, extra taxes or speculative market features.
- Tests cover money/items, event order, permissions, migration and recovery failures. Do not add tests that merely repeat labels/constants or expand the task to unrelated old release gaps.

## Ordered implementation

### 1. Freeze contracts and establish the 26.60 baseline — medium

Reconcile the guide with the confirmed decision register and add only the versioned policy/schema fields that the new behavior needs. Inspect current source, live selected pack hashes, occupied bank fixture metadata, existing escrow/awards and concurrent wall-screen changes read-only. Record a manifest for the actual starting source. Do not reset the Creative world or restore older packages over the current teller/screens/facade work. Snapshot current approvals and shared-file changes; reuse completed bank work rather than duplicate it.

Ownership: `economy/src/core/{types,ledger,financial_state,storage}.ts`, policy definitions beside existing combat/calendar modules; migration tests; version-local docs/review records. Change schema only where later phases need it.

Version existing funded cycles/contracts with their original amounts, expiry, contribution terms and claims. New policy applies to new promises. Preserve old auctions' disclosed deadlines and lots, active matches, listings, balances, tax carry, columns and all unresolved physical deliveries. Do not globally replace old monetary constants and thereby rewrite historical entitlements.

Before building dependent menus, and only after the proposed native allowance is approved, run bounded capability checks for native arena deaths/recovery, spectator direct-attack protection, shelf custody and cache potion identity. Historical failed safe-knockout probes informed approved decision34. Reuse source-bound checks that still match. This is verification of feasibility, not permission to deploy those features.

Acceptance: cold-load fixtures with active legacy promises preserve all balances, backing, goods, deadlines and recipients; malformed state fails safely. Future validation accepts the version it is reading. Replaying migration does not issue money/items or reset history.

### 2. Organized bank storage, commissioning and basic fixture linking — medium/high

Ownership: `economy/src/gameplay/admin_ui.ts`, proposed `gameplay/bank_setup.ts` and `runtime/bank_setup.ts`, current layout/config/template generators, `runtime/{bank_storage,player_columns,bank_protection_bridge}.ts`, fixture-linking/label code and the Land Claim/Grave bridge. Reuse any implementations completed under the separately approved setup assignment.

1. Produce a numbered upstairs floor plan with 40 distinct bays, each four adjacent double chests: Market A/B/C plus Special Requests. Verify floor support, all 160 pairs, lid clearance, separation, access and protected bounds. Account for existing 1.2.2 screens/facade/fixtures. Review actual occupied state before permitting any remodel.
2. Add **Finish Bank Setup** under Bank Setup & Commission. Preview origin, 40 bays, 160 pairs and planned writes. After confirmation, recheck operator identity/session, maintenance, template hash, loaded locations and every target. Refuse unknown nonempty/partial setups for inspection rather than silently adopting them.
3. Build in bounded batches with persisted per-pair intent and native observations. Use actual double-chest pairing, empty-marker witnesses and `linkPlacedColumnUnit`. Resume only verified work after interruption. Never clear inventories or reset existing accounts/bindings. Publish the market and request registries after all 80 units are verified.
4. Label each bay Stall 01–40 and its authenticated owner or Unassigned; label all four chest purposes. Refresh on ownership/name/reload changes. Names are presentation, not authority. A stable column binding survives downstairs relocation.
5. Request real claim/grave acknowledgements and run core commissioning last. Report individual blockers. Do not turn maintenance off or bypass readiness to claim completion. Card/teller services become available when genuinely ready, even with zero downstairs shelves placed.
6. Supply the custom `economy:market_stall` and native birch shelf placement instructions. Scoped renovation permits operator placement only in reviewed fixture locations. User places 10/10 inward-facing units. The tool selects a stall/bay, taps counter then adjacent shelf, previews and confirms one binding after permission/reach/orientation/conflict rechecks. Both fixtures route to that same shop; copied/unlinked blocks gain no service rights. Existing stock/ownership is never moved by relinking.

Acceptance: 40 visibly grouped/labeled bays, 160 native 54-slot pairs, correct 120+40 registries, no cross-owner stock, five working authorized tellers and card activation independent of shelves; safe interrupted setup/resume; occupied/unknown cases refuse; labels and links persist/reconcile; no stale/duplicate mappings; non-OP buyer reaches intended menu but never raw protected storage. User placement and client checks are explicitly required for final downstairs acceptance.

### 3. Shared evening clock, funding and combat rules — high

Ownership: existing `core/{lottery_schedule,lottery_services,auction_calendar,bounty_engine,combat_services,streak_powers,royal_treasury,treasury_policy}.ts`; `gameplay/{financial_gameplay,combat_integration,combat_ui,crown_finance_adapter,treasury_alerts}.ts`; `runtime/{combat_runtime,tracker_compass,combat_log_departures}.ts`; relevant Land Claim/Grave integration.

Reuse civil-time helpers. One durable coordinator handles 21:45 hunt/tracking pause, 21:55 invitation popup, 22:00 cutoff and midnight resume. At Saturday cutoff, freeze the same roster plus verified wealth/kill standings BEFORE payouts/refunds/rebates can alter the result. Persist cutoff identity/results before processing obligations across ticks. Every participating financial entry point checks for a due cutoff before mutation, so timer ordering cannot admit late purchases/bids or contaminate a snapshot.

Keep auction/eligible lottery entries open until 22:00 for new scheduled entries; preserve quorum/ticket/fee rules. Contributions retain individual deadlines and four-hour cancellation locks. Distinguish hunt pause from general wilderness peace. New contracts use two sessions ending at 22:00. Restart or clock regression must not reopen settled eligibility or reset an episode.

Separate three decisions: legal damage, eligible progression/weekly kill credit, and accepted bounty payment. Implement ordinary wilderness PvP, bilateral safe claims/civic protection, team friendship, arena-role overrides, 30-second actual-respawn shield and early shield removal on a legal attack. Credit once per team/victim/hour, with persistent attacker identity protection against team switching; repeats do not extend expiry. Victim streak resets on uncredited ordinary death; team points remain. Same-team/test/duplicate/farmed events do not score. Existing combat-log recovery cannot erase or duplicate these outcomes.

New funded cycles reserve at most 150 coins: 100 Ascension plus 50 maximum civic Rampage outcome. At Rampage, distinguish the visible 25-coin hunter bounty from the additional 25 held for the possible 50-total survival award. Hunter victory or early Ascension releases only genuinely unused commitments; do not sweep an unearned survival top-up. Show a 25 civic bounty; survival pays 50 total; early Ascension sweeps only actually held 25 civic and qualifying private contributions, with no unearned survival award. A completed survival can precede the later 100 base. New unfunded cycles retain nonmonetary progression and never acquire cash entitlement silently mid-cycle. Paid two-coin acceptance remains separate from progression enrollment.

Build automatic staff-chest refill on verified diamond custody/deposit, with recorded debit/backing/credit and uncertain-transfer recovery. No customer chest stock or creative material generation. Retain all existing fee rates and fee routing.

Acceptance: before/at/after all three evening boundaries and midnight; DST; two-session posting boundaries; reboot; multi-payout ordering; unaccepted/legal kills; both directions of claims; projectile/effect paths; team switches/relogs/hour expiry; shield attacks; 25/50/100 arithmetic; old 50/200 commitments; depleted chest; interrupted physical refill; no duplicate/unsupported backing.

### 4. Native teams and weekly awards — high; depends on 1 and 3

Add a small `core/teams.ts`, `core/weekly_competition.ts` and `gameplay/teams_ui.ts` (names proposed, not created); integrate with existing account, finance, wealth, combat and menu code. Teams use authenticated account IDs, stable team IDs and persisted membership history. Reference Vertex creation/browse/invite/application/roles/chat flow. Four members, solo teams allowed, no automatic claim trust/home/shared funds, 24-hour switches and selected lock, at most four distinct weekly scorers. Losing a member never erases earned team points or imports their historical scores into a new team.

Use the same authoritative death receipt for personal eligible kills and team weekly score. Wealth uses the existing verified snapshot across online/offline accounts. Persist weekly results, roster, recipient designations and all ties. Add Top Merchant/Top Hunter cosmetic recognition and selectable earned title with team tag; compose it with existing WANTED/shield/combat status in the current identity writer.

Update existing civic boards/screens with winner names/titles; use the same recorded results in player labels/team menus, without adding decorative structures or banner-item rewards.

Reserve Charter budgets before issuing entitlements; integrate half-of-actual-tax rebate at successful market settlement, with fractional carry so splitting sales does not change entitlement. Rebate credited once to the seller from the reserved budget; all former/current snapshot members share that team's cap. Expire unused Charter budget at next cutoff and return unused funds correctly.

Cache manifest per winning team: 256 arrows, 128 cooked beef, four plain shields, four ordinary three-minute Swiftness I potions, four ordinary three-minute Fire Resistance potions, 16 cobwebs. No coins, pearls, carrots or wind charges. Reuse durable award delivery patterns, while explicitly separating server-created prizes from player escrow goods. Store week/team/manifest/recipient and observed delivery state; never invent a second copy after ambiguity. Never-expiring unclaimed awards must remain efficiently addressable without loading all historical claims each tick.

Acceptance: full prizes for tied teams; no zero-score awards; correct offline membership; membership changes/cooldowns/scorer slots; departure warnings; pre-payout cutoff; restart settlement; fractional rebate conservation and cap; one cache per winner; absent leader/disbanding; long-delayed claims; actual potion identity; full inventory, partial transfer and reload.

### 5. Three arena modes in the shared arena — high; depends on 1, 3 and 4 policy boundary

Extend `core/colosseum_engine.ts`, `core/combat_services.ts`, `runtime/combat_runtime.ts`, `gameplay/{combat_integration,combat_ui,arena_checkpoint,arena_setup_ui}.ts` and existing recovery modules. Represent ranked/casual mode explicitly; do not pass zero into a paid stake tier to pretend it is casual.

Ranked 1v1/2v2 retains 5/10/25 stakes, fee, ELO and actual-death/grave/XP/home-spawn recovery. Casual 1v1/2v2 and FFA have no stakes/fee/ELO and use native actual-death elimination under decision34. All exclude wilderness progression and suppress owned wilderness powers; accepted arena sides override social-team friendship. Casual and FFA allow the selected spectator potions; ordinary spectator attacks and arena admission remain controlled.

Extend the existing match lifecycle with explicit mode and one persisted arena reservation. Use the existing queue/form infrastructure, retaining request order among fully ready groups/rounds; no mode can acquire the pit while another is reserved/active/cleaning up. Register up to eight FFA start positions inside the existing geometry. With two or more accepted players, start the 30-second FFA countdown, allow entrants up to eight until ACTIVE, then freeze the roster. FFA ends at one survivor or five minutes; timeout/zero survivors has no winner. Casual queued matches preserve their existing acceptance/countdown/timeout flow with actual-death elimination and the selected immediate safe withdrawal behavior.

Persist `matchId`, mode, roster, active/eliminated/withdrawn status and result. A confirmed native death, safe Leave button, disconnect, dimension change or leaving the registered bounds makes participation inactive. Per-hit checks must use current roster/status and actual location, not wait for a later position poll. Block further damage before deferred safe-return writes. A continuing 2v2 partner remains active. An eliminated/withdrawn player cannot rejoin the same match or enter another while their old match or return recovery remains unresolved. Spectating does not reactivate them. At terminal result, save the result once and reconcile every participant's safe exit/respawn; a failed teleport stays protected/pending, never reported complete. Keep the shared arena reserved until active fighters and required cleanup are resolved; ordinary spectators retain allowed gallery access. Interrupted casual matches safely terminate without fabricated winners, deaths or item recovery; preserve existing ranked financial/recovery semantics.

For voluntary casual/FFA safe exits, restore recorded entry health/hunger and retain actual consumed items/armor wear. Store that small snapshot before admission; no inventory cloning. Actual combat deaths use normal native respawn values and the same verified Grave/XP/entrance-return/personal-spawn-restoration contract as ranked. Allow the engine to resolve absorption, armor, healing and Totems; eliminate only on confirmed native death. Never re-enable predicted lethal-hit knockouts or install health-floor/buffer prototypes. Test potion, ongoing-effect/fire and simultaneous native-death paths, plus immediate safe withdrawal. See decision34 for the explicit approval superseding the original no-death requirement.

Ranked permits spectator potions, including harmful and beneficial effects, under the user’s explicit implementation amendment. Keep direct spectator attacks blocked both ways and preserve countdown protection. Spectators remain outside the admitted roster and receive no rewards. Effect-source isolation is not required.

Acceptance: all five formats; one active reservation; ready-queue handoff; eight FFA positions/countdown/roster lock/timeout; no re-entry after native death/leave/disconnect/boundary exit; immediate safe casual withdrawal; teammate continuation; native death/grave/XP/entrance return and personal-spawn restoration for all formats without duplicate/lost custody; unchanged real gear wear/consumables; voluntary safe-exit entry health/hunger restoration; participant-specific return readback/restart; no wilderness awards from any arena; ranked spectator potions and direct-attack protection.

### 6. Protected birch shelf samples and rotation — high; depends on phase 2

Ownership: `economy/src/runtime/{bank,bank_storage,layout,bank_access_policy,bank_protection_bridge}.ts`, new cohesive storefront/sample module, `gameplay/{admin_ui,stall_ui}.ts`, bank layout/template packaging files and Land Claim fixture bridge. Coordinate these shared files with bank wall-screen work.

Reuse phase 2’s reviewed40-position layout (20original perimeter plus20island positions, all chairs/armrests retained), operator renovation mode and stable counter/shelf/bay registrar. The user places `economy:market_stall` counters with birch shelves directly above, fronts inward; Codex validates and links them. Add only sample protection/custody, owner labels above the shelf and display management. Preserve teller/chair/stair/panel/wall-screen clearance; no second registrar or automatic replacement of user fixtures.

First prove native shelf inventory, transfer, orientation and protection capabilities on the pinned engine. Proposed minimal storage implementation: reserve six ordinary native slots in that owner’s existing market column for the six hidden samples, with a distinct DISPLAY custody role. Three other items physically occupy the shelf. This reuses protected storage without adding chests or using Special Request slots. Capacity accounting must reserve the six slots before accepting a nine-sample pool, expose their use, and refuse safely if existing customer goods leave insufficient space. Never evict sale/restock stock. Prove the capacity and recovery model before enabling rotation; report a genuine incompatibility before proposing new containers.

Shelf and counter route to the same owner/buyer service with existing Bank Card checks. Protect against native swaps, powered hotbar interactions, hoppers/extraction, break/explosion/piston paths and operator raw swaps. Deposits, replacement, closure and missing fixtures use ownership-aware return/recovery. Owner labels derive from persisted names, including offline accounts. Rotation moves real samples every 60 seconds; never clones sale goods or performs a second transfer after uncertain writes.

Acceptance: one prototype before twenty fixtures; exact fixture access/counter-copy rejection; owner/non-owner/OP/cardless matrix; nine-sample conservation; sold rare item without duplicate display; missing/unloaded shelf, crash mid-rotation, closure and new owner; verified aisle/panel access and iPad label readability. No occupied-world remodeling until its coordinate manifest is reviewed.

### 7. Packs, discounts and compact shop menus — high; depends on 1–2 and storage proof

Ownership: existing `core/{types,engine,ledger,registered_storage,restock_engine}.ts`, `runtime/{escrow,restock_custody,item_fingerprint}.ts`, `gameplay/{stall_ui,restock_ui,validation}.ts` and their focused tests. Extend existing purchase intent, locks, source slots and recovery, rather than inventing a second transaction engine.

One listing can represent up to six exact components at one whole price. Normalize legacy single-item lots without moving stock unnecessarily. Twenty-slot entitlement permits packs and same-listing quantity discounts; ten permits display rotation; five keeps manual display and existing restock. Backend rechecks tier/access on every mutation.

Reserve all requested components/copies together, check capacity/metadata/current revision, then use recorded physical delivery and settle actual discounted payment once. Interrupted partial native delivery uses observed per-component recovery; never pretend native inventory writes are atomic or refund-and-reissue blindly. Restock only complete packs, preserving one listing position, price and exact component identity. Samples never silently become sale stock.

Buyer flow: five-row catalog → separate details → quantity/offers → explicit purchase confirmation. Show exact multiplied contents, critical metadata, total, current/resulting balance. Back preserves page. Stale stock/price refreshes for a new confirmation. Owner management includes existing operations plus sample management, customer preview and visible locked feature explanations. No charge on browsing or touching a locked feature; unqualified features stay unavailable.

Acceptance: 193-arrow conservation example; legacy lots; six-component packs; missing component; discounted ordinary lots/packs; final price/tax/carry; simultaneous buyers/repricing; inventory fragmentation/full inventory; partial writes/restart; incorrect tier; long names/metadata and real phone/iPad navigation.

### 8. Integrate, qualify and release the complete new-version candidate — high

Codex owns all phases serially; no delegated workers. Components can be developed independently only after shared schema/combat/clock contracts are fixed. Central money, storage, identity and bank geometry files have one integration owner. Recheck concurrent changes before edits/integration; no reset/stash/clean or automatic commit/push.

Run focused existing checks after each changed component. At integrated candidate, from `source/server-addons/economy`: `npm run typecheck`, `npm test`, `npm run build`, `npm run validate:pack`, `npm run package`, `npm run verify:dist`. Compatibility: `npm test` from `source/server-addons/compatibility`; run relevant Python packaging/layout tests and overlay builds for changed assets. Preserve existing auction source-evidence gate; a changed auction calendar can require new evidence even when reward items stay identical.

Approved combined native allowance (user instruction to execute this plan): **at most 14 disposable runs, each at most 45 seconds including shutdown, at most 630 charged seconds total including retries**. Reuse the existing pinned image, 4 CPU/4 GB limits, global server lock and campaign budget ledger; no concurrent experiments. Stop once required proof passes, and stop early on an unsupported capability. This proposal covers: four early capability runs (casual KO, spectator direct-attack protection, shelf protection/custody, exact cache potions); two bank setup/restart checks; one combat/time/claims check; one teams/crowns/refill check; two pack/sample capture+recovery checks; two shared-arena/mode checks; full-stack capture and stopped-world restore. These are maximum slots, not required repeats. An unrelated existing PASS only substitutes when its exact source/engine/behavior still matches.

The verified execution baseline was 6,176.05 charged seconds. The approved combined ceiling is **7,000 seconds**, retaining 140 seconds for cleanup; the disclosed 630 seconds fits without using migration grants. NATIVE_APPROVAL.json records actual runs and charges; the shared ledger remains authoritative. Previously approved/setup-specific runs are counted once, never duplicated as extra grants. Stop at the disclosed run/time limits.

Release acceptance: all 19 guide sections mapped to working behavior or explicitly preserved baseline; no unexplained pending product decisions; all required offline/native checks passing against current source+engine; actual non-OP buyer/seller and multiplayer checks; phone/iPad visual review; verified paired world/packs/state backup and restore. Headless pass is not client visual proof.

After approval and all gates, stage matching economy/compatibility packs for the active 26.60 server. Take a clean paired backup; preserve current world, old versions, all occupied inventory and source ownership. Apply only reviewed fixture/migration changes; validate installed hashes, ledger/backing/custody, claims and startup. Restore paired world+packs on rollback; never downgrade a 26.60 database into the old engine. Update version README, current package inventory and verification records so 1.1.0 history is not mistaken for current release.

## Direct Codex critique and stop conditions

- Largest risk: changing funded contracts through global constants. Resolve with versioned terms and legacy fixtures before rewards/UI.
- Biggest source mismatch: legal kills are currently coupled to paid bounty authorization and progression to funded claims. Fix the authoritative decision path before adding team score listeners.
- Midnight and timer callbacks alone cannot guarantee pre-payout cutoff. Guard financial mutations with a persisted due-cutoff barrier; do not maintain separate team/auction/lottery snapshots with different order.
- Native multi-item/shelf transfer is not atomic. Reuse intent/observed recovery and test interruption at each real custody boundary. No success message before verified state.
- Full tied prizes are now deliberate. Reserve 20 per Wealth winner rather than reuse the guide's obsolete shared budget; cache quantities also multiply per winning team.
- No-expiry claims and membership history need indexed access and bounded active windows, not full-history per-tick scans or deletion of unfulfilled entitlements.
- Safe casual knockouts and physical shelf controls remain unproven capabilities. Ranked spectator potions are now explicitly allowed. Qualify them early; report an actual limitation rather than substitute unapproved gameplay.
- Parallel bank wall-screen/teller work is real. Reconcile current files and coordinates; do not use the migration source snapshot as the final deployed baseline.

## Coverage and completion criteria

| Input requirement | Phase |
| --- | --- |
| Guide 1: teams | 4 |
| Guide 2–3: wilderness safety, shield, anti-farming | 3–4 |
| Guide 4–6: progression, bounties, evening schedule | 1, 3 |
| Guide 7–8: crowns, titles, Charter, hunting cache | 4 |
| Guide 9: Treasury, backing, unchanged fees | 1, 3–4 |
| Guide 10 + confirmed amendments: one arena, five formats, approved actual-death casual combat, FFA rounds | 1, 5 |
| Guide 11: physical stalls/linking | 2, 6 |
| Guide 12–13: tiers, owner menus, samples, rotation | 6–7 |
| Guide 14: restocking | 7 |
| Guide 15–17: packs, discounts, buyer screens/access | 7 |
| Guide 18: upstairs storage/operator responsibility | 1–2, 6–8 |
| Guide 19: decisions and rollout | All; final phase 8 |
| Incorporated bank setup plan: grouped 80 pairs, labels, manual placement/linking, commission | 2 |

Overall effort is substantial: the highest-risk work is native casual safety and multi-item financial/custody recovery. Bank setup and menus reuse existing infrastructure; no separate performance optimization project is added. Measure bounded label/rotation/round checks under the existing native fixtures and investigate only an observed regression.

The implementation is complete only when the confirmed behavior is working, old entitlements/goods remain intact, source-bound offline/native checks pass, the user’s storefronts are placed/tested and linked within the approved40-position capacity, with gradual additions supported, actual player/client checks pass and the approved paired deployment is verified. A failed capability is an explicit blocker to that feature, not permission to silently omit it from “everything complete.”

Planning verification completed: source/document review, code-path inspection, handoff/process reconciliation, all 19 guide sections plus the bank-plan coverage, the confirmed decision register, eight ordered phases, document links/whitespace and a direct Codex consistency critique. Historical product test counts are not new test runs and do not certify the proposed mechanics. This task edits only planning/handoff documents; no implementation, world writes, native experiments, commits or deployment.


## Execution checkpoint

Implementation is active, not complete. BASELINE.json preserves the pre-implementation source/installed snapshot and original plan hash. Native bank attempts6/7 passed their exact stacked80pair/setup/protection/commission/coldreuse and fixture checks; later source changes require matching evidence. Current source includes authoritative teams, grouped bank setup/journal, labels, downstairs binding/renovation, explicit-version2 death-capture credit/funding/liability settlement, respawn-shield/kernel foundations and staff reserve custody/refill foundations. Default live combat remains legacy1; the shared coordinator, native combat/staff wiring and later phases remain open. Phases3–8 and full client/manual fixture acceptance are unfinished. Refer to CODEX_HANDOFF.md for actual checks, process handles, boundaries and next executable work. No live world has been changed by this implementation task.


### Completion testing allowance — 2026-10-29

User explicitly approved: “i approve as much test allowance and bedrock runs you need. keep testing until the whole goal is compeled”. This supersedes the earlier run-count and cumulative testing ceilings for necessary completion work. Execution continues in bounded, recorded batches rather than an uncontrolled loop. The first new batch allows24additional disposable runs and1080additional charged seconds from the18-run/411.59-second campaign checkpoint: maximum42runs,1491.59campaign charged seconds and8000aggregate seconds. Further necessary batches are covered by the user instruction and must be recorded before use. The pinned engine, global BDS lock,4CPU/4GB limit,45seconds including shutdown per run,140-second cleanup reserve and source-bound proof requirements remain. A matching scopedPASS stops redundant reruns; changed source, failures or unresolved coverage justify further targeted checks. This approval does not authorize unrelated experiments or an automatic live rollout. NATIVE_APPROVAL.json and the shared budget ledger remain authoritative for actual use.
