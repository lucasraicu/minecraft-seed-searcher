# Gemini handoff: complete and qualify the combined implementation

Prepared 2026-10-26. Workspace: `/Users/lucasraicu/Downloads/minecraft-seed-searcher`.

## Assignment and completion standard

Complete the remaining approved bank/economy, Special Requests, milestones, realm
map, gazebo lottery and Daily Crown Auction work. Reuse implemented work; do not
rebuild features merely because an older handoff calls them pending. Deliver a
working integrated development candidate, reproducible acceptance evidence and a
truthful list of native/client/release blockers. Live deployment is separately
approved; this document does not authorize it or waive repository approval gates.

The user is handing this plan to Gemini. This document does not itself launch
workers, grant overlapping file ownership or authorize a new architecture.

## 0. Establish current state and exclusive ownership first

1. Read `AGENTS.md`, `CODEX_HANDOFF.md` and the references at the end. Use High
   reasoning. Inspect Git changes, active processes, actual source, tests and
   current owner handoffs. The primary workspace is extensively dirty.
2. The OTHER bounty/finance chat currently owns shared financial integration:
   `src/core/engine.ts`, `storage.ts`, `ledger.ts`, `types.ts`, `cow_storage.ts`,
   `auction_calendar.ts`, `financial_state.ts`, `financial_gateway.ts`,
   `fee_router.ts` and shared financial schemas. Do not edit these until that owner
   explicitly hands them off or accepts your scoped integration patch. Coordinate
   ownership of `runtime/platform.ts`, `gameplay/index.ts`, teller/card/stall
   menus, financial gameplay and shared test/build wrappers as well.
3. Existing auction presentation/reward modules came from this Codex chat:
   `gameplay/crown_auction_ui.ts`, `runtime/crown_items.ts`, `core/crown_rewards.ts`
   and their tests. They are ready for review/integration, not native certification.
4. New work is appearing concurrently: `core/crown_claim_port.ts`,
   `gameplay/crown_finance_adapter.ts`, `financial_gameplay.ts`, registered storage
   helpers and financial services. Inspect them before planning duplicate work.
   Current auction source already contains21:30/22:00 timing and a claim interface.
5. Produce `REMAINING_WORK_STATUS.md`: requirement, current source/test evidence,
   missing behavior, owner, dependency and acceptance check. Classify each as
   COMPLETE VERIFIED / IMPLEMENTED NEEDS INTEGRATION / NEEDS IMPLEMENTATION /
   NEEDS NATIVE OR CLIENT QUALIFICATION / BLOCKED. Missing proof is not proof that
   source is absent. Keep a separate conflict list for stale requirements.
6. Preserve all changes. No reset, stash, clean, overwrite, commit, push, live
   migration, live remodeling, account switching or unrelated process termination.
   If workers are used, follow AGENTS.md: isolated snapshots, exclusive owned
   paths, exact allowed commands, dependency/write preflight and bounded resources.

## 1. Binding product rules

Latest explicit user confirmations override older examples. Do not resurrect
old soft-close, small/big lottery, grandfathering or burn-overflow rules.

| Area | Required behavior |
|---|---|
| Currency |1diamond=10coins; integer coins; withdrawal costs11coins per diamond including1coin fee;5% sales tax accumulates fractions per seller and automatically deducts whole coins |
| Accounting | One authoritative ledger for accounts, request escrow, auction bids, Daily/Mega liabilities, Treasury/combat liabilities and historical burns; preserve physical diamond backing without double-counting |
| Future fees | Latest approved fee allocation fills eligible Daily funding up to100; overflow replenishes Treasury. Saturday fees replenish Treasury. Historical burns remain burned. Verify source-specific routing against the finance owner's latest approved rule matrix |
| Stall tiers |10coins opens5ACTIVE listings; +10 reaches10; +20 reaches20. No free legacy20-listing grant |
| Requests |1free active Special Request; +10coins upgrades to5.50open requests bank-wide.3-day expiry, cancellation before fulfillment, full reward refund, no extra request posting fee |
| Storage |20player columns, each3market double chests plus1separate request double chest. First service enablement reserves one whole column; second service reuses it. Card activation alone reserves nothing |
| Card | Free teller activation, authenticated-account ownership; carry paired card anywhere in inventory/offhand. No Xbox-ID requirement or transferable bearer ownership |
| Restock | Exact seller-set bundle quantity, price and verified identity. Ordinary matching stacks automatic; special items explicitly approved individually for queue |
| Request completion | One player delivers the full quantity at once; verified special requirements only. Poster-owned protected storage; fulfiller receives pending earnings. Full delivery collection requires sufficient inventory space |
| Daily lottery |5coins/ticket, max5/account/Chicago day;100coin prize, quorum2paid accounts; retain entries/funding when ineligible; Saturday disabled;10PM Chicago draw, offline credit/protected saved winnings |
| Mega lottery |200coin Saturday jackpot; failed quorum cancels and fully refunds tickets. Obtain exact existing approved ticket price/cap/quorum/entry cutoff from current finance records; do not copy Daily values or guess |
| Auction |24-day catalog;10coin opening bid each lot;00:00opening,21:30HARD bidding close,22:00settlement, America/Chicago; no new soft-close extensions; operator-configured Day1; stop after24until operator restarts |
| Bounties/combat | Keep item Special Requests separate from PvP bounties. PvP bounties expire next21:30Chicago. Preserve finance/combat owner's approved rules; personal arena gear may wear normally |
| Receipts/chat | Latest20detailed completed-sale receipts; unread totals independent. Public sale announcement after confirmed delivery, tax/net private. Persist attempt before sending; rare crash loss preferred to repeat attempts |
| World day | Each new Minecraft day, including sleep: “Day42has begun!” and verified richest player's wealth. No hourly loop, login replay or currency award |
| Bank | Five tellers; leftentrance Market Listings, rightentrance Wealth, formerATMwall Special Requests. Clickable boards, short floating labels, paginated native forms. Leaderboard is on wall, not tellers |
| Protection | NonOP no break/place/unauthorized interaction; public tellers/stalls/boards allowed; all explosions blocked. Preserve fast staff-boundary guard and truthful teleport API limitations |
| Devices | Target touch/controller/keyboard. Phone/iPad available initially; other client/connection routes require later proof. Native forms; no required chat typing/hover/device-specific gestures |
| Season | Four weeks is an estimate; no automatic reset/closure or outstanding-claim disposal. Operators handle closure |

## 2. Wave A — unify finance and persistence (shared owner)

Objective: finish one transaction authority before consumers depend on it.

- Reconcile COW adapter, account/operation types, Treasury identity, service state,
  job/lottery/auction/combat liabilities and fee routing. No competing engines or
  duplicate Treasury buckets; account caps include the relevant pending balances.
- Preserve intent-before-native-effect and verified final publication. Ambiguity
  fences affected accounts/custody; never roll back memory and continue as though
  an uncertain external effect did not happen. Property readback is not a proven
  disk-flush acknowledgement.
- Verify v1/v2migration, old receipt retention, burn counters, tax carry and
  operation compatibility. Malformed/unsupported/unbalanced input fails closed.
- Preserve referenced recovery/lifecycle evidence through pruning; bounded GC
  cannot delete pages reachable by retained roots or active recovery.
- Check protected refunds/offline winnings and capacity overflow: preserve backed
  claims without rerolls, silent loss or unbacked currency creation.

Acceptance: actual engine/store tests for cold restart, corrupted/missing pages,
lost intent/final writes, migration, concurrent participants, replay, capacity,
held liabilities, GC and global monetary conservation. Replay tests must use
reconstructed state, not merely warm in-memory objects. Review any architectural
change under the existing significant-change approval process.

## 3. Wave B — activation, progression and four-chest columns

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

## 4. Wave C — restocking and Special Requests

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

## 5. Wave D — Auction House and lotteries

Auction presentation already exists. Read `AUCTION_UI_AND_REWARDS_DELIVERY.md`.

- Connect `CrownAuctionMenuPort` to authenticated account snapshots, safe access,
  authoritative bids and durable claims. Review the newly appearing finance
  adapter before adding another. Filter claims by owner server-side.
- Wire board/teller entry points. The global form session must remain owned;
  nested teller claims use the documented caller-owned-session option.
- Finish operator calendar setup and scheduled opening/settlement. Verify
 21:30hard close,22:00settlement, DST, old timing-state migration and day24stop.
- Verify self-raise delta, immediate outbid refunds/protected overflow refunds,
  offline saved winner, exactly-once Treasury credit and no repeated settlement.
- Bundle and run `tools/bedrock/crown_rewards_probe.ts` in an approved disposable
  server. Verify all24exact lots; mock passes are not native qualification.
  Particularly test actual vanilla bundle contents surviving clone/readback,
  enchanted books, standard weakness potion duration and full equipment durability.
- Unsupported lots must not accept bids or silently substitute rewards. If the
  approved physical bundle cannot be produced on the pinned API, report the
  specific blocked requirement; obtain approval before changing the product.
- Durable claims: prepare full reward and capacity before irreversible writes;
  save delivery intent first, perform one verified delivery, finalize or block
  ambiguity. Bind claims to approved catalog identity/version. Demonstrate no
  duplicate grant after disconnect, crash, restart, stale form or repeated tap.
- Finish Daily/Mega terminal menus, purchase confirmations, limits, receipts,
  winners/status, automatic offline credit, protected claims and failed-quorum
  handling. Purchases and draws serialize against saved entry deadlines.
- Verify non-ticket fee routing and source-specific ticket routing against latest
  approved finance rules; old burned-ticket/overflow designs are historical.

Acceptance: timetable boundary/DST/clock-regression tests; no catch-up draw for a
missed unstarted Daily opportunity; recover started draws/saved winners safely;
ticket replay/stale deadline/caps/quorum/refunds; native all24reward receipt and
real inventory delivery fault/restart evidence.

## 6. Wave E — bank UI, protection, receipts and progression feedback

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

## 7. Wave F — milestones and trusted event producers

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

## 8. Wave G — maps, gazebo and packaging

- Qualify actual256block map-grid snapping against the unchanged2048border and
  bank reference center; do not silently shift border or substitute81maps.
- Verify all64physical maps and wall positions, copied-map updates/live player
  tracking, persistence and portability. Empty frames and64waypoints are not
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

## 9. Final correctness, optimization and release gates

1. Run meaningful existing checks for all changed components: core, gameplay,
   runtime, bank, compatibility, strict typecheck, packaging and distribution.
   Use the prepared dependency archive/wrappers; do not silently upgrade pinned SDKs.
2. Resolve current failures rather than relying on historical pass counts. Prior
   known bounty timing assertion21vs20 may already be fixed by its owner: verify.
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
   and meaningful expected gain. No new broad mask search. Existing6000second
   profiling cap is campaign-specific, NOT an automatic feature-test allowance;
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

## Execution sequence, risk and reporting

First finish inventory/ownership and the finance rule matrix. Wave A is the
highest correctness risk and prerequisite for monetary consumers. B precedes C;
financial services in D depend on A, and reward qualification may run independently
in a bounded disposable fixture. E/F follow stable service contracts. G can proceed
on separately owned assets/tooling. Final integration/optimization follows feature
completion; native capability probes should happen early enough to expose blockers.

Use an exclusive writer per shared file. Independent work may proceed in parallel
only when ownership, generated output and process/resource use do not overlap.
Do not estimate a firm completion time before native reward/storage/map blockers
are measured. Report progress by accepted work packages and evidence, not percent
complete based on file counts.

Deliverables:

- `REMAINING_WORK_STATUS.md`: live requirement-to-evidence checklist and ownership.
- `RULE_RECONCILIATION.md`: latest rules versus stale docs/source; decisions needed.
- `INTEGRATED_ACCEPTANCE_RESULTS.md` plus machine-readable results/raw receipts.
- `FINAL_PERFORMANCE_REPORT.md`: reproducible conditions, distributions and gates.
- `RELEASE_READINESS.md`: candidate hashes, backup/restore proof, client matrix,
  open blockers, no unsupported completion/deployment claims.
- Updated factual handoff, including active processes and next executable steps.

Completion requires actual integrated behavior and required verification. A mock
pass, exported helper, built probe, screenshot or worker SUCCESS alone cannot close
an end-to-end item. Do not run the overall completion notification while required
work remains or while awaiting input; delegated workers never run that hook.

## Reference set

- `reviews/manual-bank-setup-2026-10-25/COMBINED_IMPLEMENTATION_PLAN.md`
- `reviews/manual-bank-setup-2026-10-25/ALL_SYSTEMS_RELEASE_PLAN.md`
- `reviews/manual-bank-setup-2026-10-25/CURRENT_IMPLEMENTATION_REVIEW.md`
- `reviews/manual-bank-setup-2026-10-25/PLAYER_STORAGE_COLUMNS_AND_FINAL_OPTIMIZATION.md`
- `reviews/manual-bank-setup-2026-10-25/TELLER_ACTIVATION_AND_ASSIGNMENT.md`
- `reviews/manual-bank-setup-2026-10-25/PAID_CAPACITY_PROGRESSION.md`
- `reviews/manual-bank-setup-2026-10-25/BANK_ECONOMY_ACCEPTANCE_CASES.md`
- `reviews/manual-bank-setup-2026-10-25/ARGON_ACCEPTED_FIXES_AND_INVESTIGATIONS.md`
- `reviews/manual-bank-setup-2026-10-25/DAILY_WEALTH_ANNOUNCEMENT.md`
- `reviews/manual-bank-setup-2026-10-25/AUCTION_UI_AND_REWARDS_DELIVERY.md`
- `reviews/manual-bank-setup-2026-10-25/AUCTION_CHAT_OWNERSHIP_HANDOFF.md`
- `server-addons/economy/docs/AUCTION_HOUSE_SPECIFICATION.md`
- `MAP_AND_LOTTERY_HANDOFF.md`, `structures/SURVEY_64_MAPS.md`
- `reviews/storage-native-profiling-2026-10-26/DEVELOPMENT_INTEGRATION_APPROVAL.md`
- `reviews/storage-native-profiling-2026-10-26/evidence-focused-v1/`
- Other finance/combat chat's newest approved decisions and handoff. Old reference
  documents contain superseded values; the latest explicit user decisions govern.
