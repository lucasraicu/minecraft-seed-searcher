# Five-feature economy expansion — revised specification

Revision 2, 2026-10-25. Feature decisions below are user-approved. The technical design and implementation plan remain proposals until final plan approval. This task edits documentation only.

Companion: [implementation plan](/Users/lucasraicu/Downloads/minecraft-seed-searcher/reviews/five-feature-plan-2026-10-25/IMPLEMENTATION_PLAN.md). Independent review: [critique and resolutions](/Users/lucasraicu/Downloads/minecraft-seed-searcher/reviews/five-feature-plan-2026-10-25/PLAN_CRITIQUE.md).

## 1. Confirmed decisions

| Area | Required behavior |
|---|---|
| Delivery order | Revise this specification and present the independently critiqued implementation plan before coding. |
| Diamond deposit | One ordinary diamond credits 10 coins; no deposit fee. |
| Diamond withdrawal | One diamond costs 11 available coins: 10 base plus one permanently burned fee. |
| Market tax | Seller pays 5% through a persistent fractional carry per seller, across all their sales. Buyer pays the displayed full bundle price. |
| Transfers | Free, online recipients only, available coins only. Card flow confirms recipient and amount. Pending earnings must first be collected at the bank. |
| Geography | Card, directory, /pay and !pay retain the commissioned 2048-by-2048 Overworld territory. Physical trading, deposits, withdrawals and collecting earnings retain their existing local access requirements. |
| Restock | Optional per listing; use that seller's assigned bank stock. Always sell the seller's exact item, bundle quantity and price. |
| Fixed bundle clarification | A listing for 16 carrots at 40 coins stays purchasable while enough eligible stock exists. Ten carrots are insufficient: wait for more, without changing quantity or price. |
| Storage | Keep 20 stalls and three dedicated upstairs joined double chests per stall. Track buffer stock separately from listings and recovery. Provide owner deposit/retrieval menus. |
| Recovery | Pause a template after uncertain delivery or recovery; resume after resolution and valid stock checks. |
| Receipts | Last five detailed completed sales, with aggregate totals for older unread sales. Login or next card/teller opening announces unread sales once; history remains browsable. |
| Public sales chat | All online players see: `[Market] Alex bought 16× Golden Carrot from Steve for 40 coins.` Tax and seller net stay private. Announce after confirmed delivery; delayed purchases become eligible when successful delivery is proven. |
| Chat crash policy | Prevent repeated dispatch attempts. A crash between permanently claiming an announcement and sending it may lose that announcement. Do not retry an uncertain send. This limitation was explicitly accepted. |

No stackables-only restriction or special-item queue has been approved. The clarification establishes fixed bundles from assigned stock. Exact-item qualification is an engineering acceptance condition; unverifiable identity must stop the affected refill and be reported, rather than silently substituting an item or inventing a gameplay restriction.

## 2. Monetary accounting and persistence

Let C be the sum of all accounts' available and pending coins, R the recorded reserve diamonds, and B the cumulative permanently burned coins.

`C + B = 10 * R`

Persist separate market-tax and withdrawal-fee totals; B is their checked sum, not another independently mutable balance. All amounts, products and sums must be safe nonnegative integers. The reserve excess represented by B is non-spendable backing; no surplus withdrawal or reissuance feature is included.

| Operation | Change in C | Change in B | Change in R |
|---|---:|---:|---:|
| Deposit D diamonds | +10D | 0 | +D |
| Withdraw D diamonds | -11D | +D | -D |
| Sale at P, tax T | -T | +T | 0 |
| Transfer / collect pending | 0 | 0 | 0 |
| Existing backed admin give/take A | +A / -A | 0 | +A/10 / -A/10 |

Preserve the existing backed-admin model; these admin operations are not fee burns. Update diagnostics and all invariant consumers. Confirmed fee collection occurs with the corresponding monetary commit, including a quarantined physical delivery. Recovery does not collect fees/tax again. No automatic monetary refund is inferred from delivery ambiguity; preserve the current evidence-based recovery policy.

Upgrade economy schema v1/v2 to v3. Validate the old invariant before migrating. New legacy defaults: burn totals zero, tax remainder zero, receipt counters zero, no templates or notifications. Preserve all identities, balances, pending balances, active/held lot entitlements, commissions, recoveries and source pins. Preserve the complete pre-migration data in the paired backup; historical terminal lots may retire from the live index only under the explicit reference-safe retention rules below. Publish an immutable generation atomically, with checksums/read-back and retained preimages. A broken legacy invariant or malformed new-schema data fails closed. Every validator must apply the intended v3 rules; replacing CURRENT_SCHEMA_VERSION alone is insufficient where code checks literal version 2.

Extend ledger load/save metadata, category sharding, AccountRecord validation and operation-type allowlists. Define validators for templates, sale lifecycles and notification claims. Preserve existing v1/v2 migration tests. After new transactions, an old binary cannot safely read the new data; rollback requires restoring a paired world/pack backup with understood loss of later transactions, never simply installing old scripts.

## 3. Withdrawal contract

Introduce an explicitly named `withdrawDiamonds(accountId, diamondCount)` operation and update every caller/test. Retain old withdraw only as a separately tested coin-budget compatibility adapter if an actual external caller requires it; never silently reinterpret its units.

Validate D >= 1, D integral, checked total 11D, available balance, reserve, inventory capacity, recovery capacity and readiness. Persist intent before external delivery. Receipt includes baseCoins=10D, feeCoins=D, totalCoinsDebited=11D, diamonds requested/delivered and recovery status. Preserve proven partial/ambiguous delivery safeguards.

Teller flow: quantity -> fee review -> confirmation -> fresh access/funds/capacity validation -> commit -> result. Slider maximum follows balance/capacity/reserve; handle a zero maximum without creating an invalid slider. Actual withdrawable diamonds are floor(availableCoins/11), subject to reserve/capacity. Coins/10 may be shown only as clearly labeled backing value, not spendable withdrawal value. Update card, teller, balance commands, rankings and bank displays wherever their labels imply cash-out value.

## 4. Market sale and fractional tax

Persist `marketTaxRemainder` per seller, integer 0..19. For a committed gross price P:

```
taxNumerator = P + seller.marketTaxRemainder
taxCoins = floor(taxNumerator / 20)
newRemainder = taxNumerator % 20
netCoins = P - taxCoins
```

Buyer available -= P; seller pending += netCoins; seller gross lifetime sales += P; market burn total += taxCoins. Change remainder only with the same committed financial sale. Across sales starting from zero carry, cumulative tax = floor(cumulativeGross/20). Precondition-refused purchases and failures without a financial commit do not advance it. A financially committed HELD sale retains its tax and carry exactly once even if the API reports a delivery/recovery error; resolution does not charge again. Fractional carry is not a spendable coin or additional reserve term.

Check buyer funds, seller combined available+pending cap using NET proceeds, integer totals, stale price/revision, physical stock and recovery capacity. Seller confirmation shows gross, estimated current tax and net; recompute under locks. Do not promise the same per-sale tax after another sale changes the seller's remainder. Buyer price and bundle remain exactly as confirmed. Preserve wealth ranking by available+pending; lifetimeSalesCoins remains gross analytics.

## 5. Transfers and access

`transferCoins(senderAccountId, recipientAccountId, amount, requestId)` is the sole monetary path. Require positive safe integer amount, distinct permanent UUIDs, sufficient sender available coins, recipient combined-wealth cap, readiness/fencing of both accounts, ordered account locks, revisions, durable intent and atomic final generation. Persist a stable request ID/result long enough to prevent stale form replay. Pending coins are unchanged. A failed save freezes the gateway; restart reads the published generation and holds unresolved intent for reconciliation rather than guessing.

The gameplay gateway resolves exactly one online recipient and validates sender identity, both players still online, sender territory, bank commissioned state, maintenance and engine health immediately before executing. Recipient need only be online; their location does not spend their balance. Card, slash and chat share this gateway. Territory uses the current inclusive +/-1024 X/Z check around the commissioned center in the Overworld. Do not reuse canMutate directly for remote transfers: it adds the existing 48-block bank proximity restriction. Extract shared health/maintenance checks while preserving teller/stall proximity separately.

Register `economy:pay` at startup with Any permission, cheatsRequired:false, a single-player selector and integer amount. Verify `/pay` alias and collision behavior on the pinned runtime; `/economy:pay` and !pay remain explicit routes. Reject console/command-block/nonplayer origins and multi-target selectors. Defer mutations from before-context via system.run. !pay parses a quoted exact player name plus strict decimal integer, cancels recognized command chat and gives usage errors for ambiguity/malformed input. Card excludes self, uses permanent IDs behind labels, and confirms name/amount. Revalidate after every await. Notify both parties after commit; action-bar notices use the existing HUD hold mechanism.

## 6. Read-only market directory

Add paginated seller/stall/item/bundle/price/location results for active, valid, purchasable listings. Search type IDs, item display names and enchantment summaries case-insensitively; include categories All, Building, Resources, Food/Farming, Equipment, Enchanted Items and Other. Proposed deterministic precedence: Enchanted Items (nonempty enchantments), Equipment (versioned tool/weapon/armor IDs), Food/Farming, Building, Resources, Other fallback. All bypasses categorization. Keep versioned explicit ID sets for remaining categories; unknown items go to Other. Fixtures include enchanted sword -> Enchanted Items, ordinary sword -> Equipment, carrot -> Food/Farming, stone -> Building, iron ingot -> Resources. Show empty/unavailable states truthfully, and visibly label sold/out-of-stock items if a stale result is opened. A listing has one seller-set bundle price, not a per-item price unless explicitly labeled as derived.

Access from local teller and the card inside its approved territory. Paginate ten results per page; refresh at page transitions. A selected result shows stall location and item details only. Purchasing requires the existing physical stall flow, with fresh revision/price and proximity checks. Define canBrowseRemote as valid player plus approved centered territory and safely readable commissioned ledger; allow maintenance browsing with an unavailable-to-buy label. Define canTransferRemote as canBrowseRemote plus no maintenance, healthy invariant, unfrozen gateway and sender/recipient readiness. Do not replace either with coordinate-only cardAllowed or the local 48-block mutation gate. Do not create accounts or mutate state solely for browsing.

## 7. Receipts and sale lifecycle

Add a durable SaleRecord keyed by original sale operation ID, retaining buyer/seller IDs, sanitized name snapshots, item preview, actual bundle count, gross/tax/net, timestamps, financial status, delivery status, recovery references, template reference and notification state. Capture it with the financial commit, rather than reconstructing it from the prunable audit log. Financially charged but uncertain delivery is explicitly HELD; do not announce it as completed.

Delivery becomes COMPLETE only on full proven delivery, or after the original sale's proven remainder is claimed and all its delivery obligations resolve. Generic admin DISMISS/RESOLVE is not proof of delivery. A written-off/lost delivery has a truthful terminal status and never gets a success announcement. Link each recovery claim to the original sale; do not charge again or create a second sale receipt. Maintain a separate monotonically increasing completion sequence per seller; timestamps are display metadata, not deduplication keys.

Embed the five latest completed receipt snapshots in AccountRecord.recentSales, with saleId, completion sequence, buyer name, item name/count, gross/tax/net and timestamp. These are self-contained copies, not pointers into prunable SaleRecords. Maintain unread count/gross/tax/net aggregates and last-acknowledged sequence independently of that five-entry window. On login or next card/teller entry, snapshot unread range, persist its acknowledgement, then display detailed recent receipts and older-unread summary. This prevents repeated automatic notices, with the same small claim-before-display crash-loss window; history remains available. Snapshot and clear only that range so new sales during display stay unread. Login text says 'since your last update' unless actual offline timing is known. Explicit history browsing does not create another automatic announcement. Unrelated sellers' sales and SaleRecord pruning must not erase these five snapshots or unread totals.

## 8. Public advancement-style sale announcements

Emit a styled public chat message through the normal world chat API, independent of BedrockAdvancements:

`[Market] Alex bought 16× Golden Carrot from Steve for 40 coins.`

Use a colored [Market] prefix with readable player/item/price emphasis, matching the general advancement-chat presentation. Keep tax/net, balances, account IDs and recovery evidence private. Use sanitized bounded text or RawMessage fields; never construct commands from item/player names. No sound, toast, Discord forwarding or actual advancement award is part of this request.

After a committed sale reaches COMPLETE, create one pending announcement keyed by saleId. The notification pump durably changes PENDING -> ATTEMPTED and verifies that save before calling world.sendMessage. A failed claim save sends nothing. ATTEMPTED is never automatically retried, including restart, exception and ambiguous send. Persisted claim prevents duplicate attempts across UI paths/recovery callbacks. The accepted tradeoff is possible loss after claim and before delivery. No claim of exactly-once receipt by every client is made. Manual admin replay is not included. Announcements reach all currently online players, irrespective of their dimension or territory.

Do not announce failed/refused purchases, fee transactions, transfers, buffer deposits or refills. Do not announce a HELD purchase until successful delivery is proven. If no players are online, keep PENDING until there is an audience; do not claim and silently discard it. Drain multiple eligible sales in deterministic completion order without merging/dropping sale messages. Proposed bounded pump: one claim/send per tick, at most one whole-generation notification commit per tick and none when no eligible work exists. This replaces the initial eight-message proposal to avoid repeated saveAll bursts and keep the possible claim-before-send loss window to one message at a time. Benchmark commit/pump work at full configured load before qualifying the rate; use a lower documented dispatch rate if necessary, without merging/dropping records. Broadcast failure cannot reverse a completed financial/item transaction.

Read-back is evidence that the generation is published through the current world-property port; that port exposes no explicit disk-flush acknowledgement. At-most-once dispatch applies to retained published state, not manual world rollback or a hard crash that loses the underlying world save. Qualify restart behavior on disposable BDS and disclose that persistence boundary; do not promise an unavailable stronger guarantee.

## 9. Exact-bundle automatic restock

Retain current supported item/listing quantity limits. Each listing template stores stable templateId, ownerAccountId, stallId, exact item identity, bundleQuantity, priceCoins, enabled state, revision, currentLotId and status READY/WAITING_STOCK/HELD/DISABLED. The seller controls item, quantity and price. Changing any of them increments template revision and invalidates stale confirmations and incompatible buffer associations.

BUFFER stock resides in that stall's existing 3x54=162 slots alongside strictly separated LISTING and RECOVERY roles. Each binding carries its actual entitlement owner, stall, role, template association, fingerprint, item count and operation evidence. A buyer recovery entitlement remains the buyer's even though its native slot lies in the seller's stall domain. Unknown or unjournaled physical items are held for inspection; do not adopt them automatically.

Owner menu: manage template; deposit matching stock from selected inventory slots with quantity/preview/confirmation; retrieve own unreserved buffer stock; enable/disable; view available whole bundles and insufficient-stock reason. Owner must be present and authorized at their physical stall. Individual item selection remains explicit; no automatic removal from a player's personal inventory, other stalls, or unrelated bank stock. Keep existing supported-item exclusions and portable-item protections. Bound the sum of manual listing slots plus template slots to the existing configured per-stall listing limit; a template and its current lot count once, and waiting/held/disabled templates keep their slot until explicitly removed.

At deposit, validate full supported item identity against the seller-selected template, using native isStackableWith for stackable items plus fingerprinted observable metadata. Preserve real ItemStacks; do not reconstruct opaque items from preview JSON. For individually distinct items, identity must be proven by a qualified source-item/binding strategy; if it cannot be proven, stop that item's automatic operation and return a precise unsupported-identity reason. Do not silently replace one enchanted tool/book with another based only on typeId. This technical qualification must be demonstrated before claiming support for such items.

Count only committed, verified, unheld BUFFER stock associated with this owner/template. Sum compatible stacks across all three pairs: ten carrots plus six carrots satisfy a 16-carrot bundle. Preserve leftovers; never change the selected bundle quantity/price. Show WAITING_STOCK below one full bundle and wake after stock deposit, clean sale, validated recovery resolution or startup reconciliation. Seller may be offline for sale/restock; deposits/retrieval require their online physical interaction.

On a clean committed sale, retire the SOLD lot, release its listing reservation, then run a distinct RESTOCK_AUTO operation. Persist source-slot before/after counts/fingerprints, destination identity, template revision and new lot ID before native effects. Lock account, stall, template, all source/destination slots and relevant lot keys in deterministic order. Verify eligibility, free capacity and exact quantity before effects. A whole matching buffer bundle may be rebound in place without cloning; split/consolidation uses a journaled move with verified native writes. No uncertain slot may be reused.

The financial sale and restock are separate transactions: refill failure cannot undo a completed purchase. Before showing final buy success/refresh, synchronously attempt the next bounded refill; mark WAITING_STOCK or HELD truthfully if unavailable. A bounded background pump/startup pass retries known-no-effect unavailable conditions, not ambiguous physical effects. Never publish ACTIVE before stock is proven. Concurrent buyers must re-resolve the current lot/revision; at most one buys each lot. Do not charge a buyer merely because a template exists without a ready full bundle.

Keep stall.lotIds as a bounded current-listing index. Remove terminal IDs from it when their successor is published, and retire terminal ledger.lots only after their immutable receipt/lifecycle snapshot exists and no recovery, pending operation, stock binding or template references the lot. Never reuse a sold lot ID for another bundle. Preserve unresolved records; preflight metadata/index capacity before any external effect. Apply equivalent safe retirement to manual sold/delisted lots. Migration preserves the old complete state in its backup before compacting terminal live-index history. Retained terminal rows needed by unresolved work are separately bounded by lifecycle/recovery capacities, not appended indefinitely to the stall record. Late callbacks for pruned terminal IDs must not recreate lifecycle/notification records. Qualify at least 10,000 successive sales on one template: no growing stall index, no overlarge single record, unchanged receipt/tax correctness and no lost entitlement.

For interrupted multi-slot moves, the default startup action is HELD for the template and every implicated binding. Preserve before/after slot evidence and deny sale/return/reuse; do not automatically roll forward, roll back, erase or clone items based on type/count alone. Operator evidence-based reconciliation is required. Tests interrupt before/after every source/destination/journal write, including failed verification and restart. Completed operations conserve exact native quantities; interrupted operations must never expose duplicate spendable entitlements even if native writes were only partly applied.

Pause restock on partial/ambiguous delivery until linked recovery is resolved. Following clean resolution, revalidate owner, enabled state, template revision and stock. Disable templates before abandonment/foreclosure; preserve buyer recoveries and prevent stall reassignment while any entitlement or ambiguous journal remains. Maintenance blocks stock mutations/refills; recovery uses explicit operator maintenance procedures.

Bulk return proposal: closing a stall freezes new listings and buffers, marks it DRAINING, and creates one persistent StockReturnRecord for that stall's seller-owned buffer bindings rather than up to 162 ordinary recovery entries. It may reference at most the stall's existing 162 native slots; at most one such manifest per physical stall (20 globally). It does not include buyer recovery entitlements. Existing buyer/item recovery limits are unchanged. Owner can claim these buffers through a teller 'Return Bank Stock' menu even after the stall is DRAINING; each claim moves one verified native stack, with capacity precheck, intent, delivery evidence and persisted remaining entitlement. Full inventory leaves the remainder safely returnable. Offline-owner/operator foreclosure can enter DRAINING without fabricating 162 ordinary recoveries; seller stock waits protected for owner collection. Any separate active-lot recovery quota failure refuses closing before mutation with actionable instructions to drain listings first. Uncertain return claims are held, not converted into unlimited extra recovery records. After the final manifest binding, buyer recovery, pending journal and fence clears and all containers are proven empty, release the stall. Test full162-buffer closure with recovery count already50, restart midway through collection, offline owner, partial/ambiguous claim and eventual release. This bulk-return flow is an explicit technical/UX proposal for final plan approval.

Upgrade native stock journals v1 -> v2 separately from the economy generation. Legacy keys map to existing lot/recovery entitlements; unresolved/unknown bindings stay held. Persist a cross-store migration journal; verify every mapping and fingerprint before enabling buffer mutations. There is no atomic transaction across world-property generations and native containers: each external effect requires intent evidence and fail-closed reconciliation. Never assume independent saves committed together.

## 10. Limits, acceptance and authorization

Proposed engineering bounds for plan approval: keep current balance/price/lot limits; five detailed receipts embedded per account; directory pages ten; existing 30,000-byte shard limit; at most 1,000 unresolved sale/event lifecycle records globally; one up-to-162-slot bulk-return manifest per physical stall. Preflight record capacity before charging; never prune unresolved entitlement/announcement state to make room. Resolved lifecycles can prune only after announcement ATTEMPTED, receipt/unread aggregates persisted and all recovery/restock references removed. Bound text to existing player/stall limits and item display names to 128 characters; validate serialized UTF-8 size and shard-index/descriptor limits. These are implementation proposals, not additional user-approved gameplay decisions.

Acceptance requires meaningful core/runtime/bank/gameplay tests, legacy migration and immutable-save fault injection, native-container phase interruption tests, full bundle conservation, exact identity qualification, receipt deduplication and at-most-once announcement dispatch. Run existing packaging qualification and qualify on disposable pinned BDS/mobile clients before claiming physical behavior works. Public chat needs two clients, successful and held/recovered purchases, no tax/net leak and no duplicate attempt on restart. This documentation makes no claim these features or new tests exist yet.

Implementation follows approval of the companion IMPLEMENTATION_PLAN.md. Live installation/restart, world migration and production deployment require explicit authorization for that concrete release.
