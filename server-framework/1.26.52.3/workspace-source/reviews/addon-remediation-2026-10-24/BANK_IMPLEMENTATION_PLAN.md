# Bank Implementation Specification — 20 Stalls, Three Double Chests Each

Reviewed 2026-10-24. Approved scope: 20 individual listings per stall (400 total), 20 stalls and 3 dedicated double chests per stall. The user subsequently authorized three Codex subagents plus a separate Antigravity compatibility-test task; Codex retains integration and deployment ownership. This is the implementation specification, not a completion report. Source implementation is underway; the new bank is not installed on the running test server. Optional improvements below remain choices. Sections 10–15 specify the player workflows, implementation contracts, options and execution gates in detail.

Pinned implementation target: BDS **1.26.52.3**, economy **@minecraft/server 2.11.0-beta**, current qualified addon stack and user-approved Beta APIs. No additional experimental flags are part of this plan. Hosting remains the Mac's disposable Docker server until the separately described Ubuntu transfer.

## 1. Objective & Scope
Modernize the Bedrock bank system within the existing 33×32×37 bank structure by migrating storage from the deprecated underground vault to a physical upstairs stockroom, establishing a dual-balance economy (available spendable coins vs. pending sales revenue collected at the bank teller), and upgrading coordinate layout management to a single versioned configuration. The user approved the bank redesign and subsequently revised its counts and builder-block design; this document records that scope. The redesign is not yet installed. Keep the current BDS/API target and qualified addon stack. Schedule any test-server restart; preserve maintenance until commissioning passes.

## 2. Agreed Architectural Design & Physical Layout
* **Building Envelope & Claim:** Single whole-bank administrative claim covering the entire 33×32×37 volume across all vertical levels. Public interaction is strictly confined to banking and stall UI menus. The physical stockroom is secured with locked doors, anti-entry boundary checks, and block/automation/explosion protection (preventing mining, pistons, hoppers, TNT, chorus fruit, and ender pearls). Safe-return guards teleport unauthorized visitors to a designated safe landing zone. Console OP commands remain out of scope for addon-level protection.
* **Ground Floor Retail:** 20 dedicated market stalls, capped at 1 stall per player and up to 20 active listings each. Each stall supports custom shop branding and automatic owner authentication. Use one custom **Market Stall Barrel** block (`economy:market_stall`, proposed ID) per stall as the shop-menu interaction block, replacing the current shulker-style markers through the versioned layout migration. These 20 public barrels are not the stock pool; normal players use scripted shop menus rather than raw container access. At 20 listings each, maximum active stall listings become 400. Listings sell real inventory items as indivisible whole lots (1 to 9,999 coins) with buyer-side verification of item type and metadata.
* **Upstairs Stockroom:** Each of the 20 stalls is assigned **three dedicated double chests** upstairs: 60 double-chest units formed from 120 native chest blocks, totaling 3,240 physical slots (162 per stall). This supersedes the previous 25-stall/shared-pool/40-double-chest proposals and the intermediate two-chest request. No other stall may allocate stock into these three assigned units. There is no underground vault. Survey all units, orientation, lid clearance, floor support and aisles; offline geometry finds 77 candidate pairs across two upstairs levels and selects 60; actual client access and stairs remain unverified. Preserve existing stock until migration is reconciled.

* **Two Configured Builder Items:** Operators receive **Market Stall Barrel** and **Bank Storage Double Chest** (`economy:bank_storage_double_chest`, proposed placement-item ID). The stall is a custom, barrel-shaped menu block with no stock inventory. The storage item places both halves of a real native double chest and registers them as one bank storage unit, with a bank label/status. This is an explicit native-container-backed design, not a promise that a decorative custom JSON model supplies a working double-chest inventory. Microsoft now documents custom block containers, but availability/behavior on this pinned target is not assumed; no additional experimental world flags are enabled automatically.
* **Placement & Registration:** During an operator's bank-setup session, preflight bank ownership, allowed floor/stockroom area, both empty destinations, floor support, chest neighbors, facing and lid clearance before consuming an item or changing blocks. Reject ordinary-player placement, orphan halves, unintended joining, duplicate IDs and occupied destinations. Place/register the 20 stall barrels first. For each storage placement, the operator selects its registered stall from a setup list; assign storage A, B or C automatically and reject a fourth unit for that stall. Register the bank, dimension, stable stall ID, unit ID and both chest coordinates; never infer ownership from typed names, labels or nearest-stall distance. Registration updates the setup checklist; trading remains disabled until commissioning verifies 20 stalls and exactly three valid chest pairs per stall (60 total) and protection/readiness.
* **Single Canonical Live Registry:** A commissioned bank uses one persisted, versioned stall-to-storage registry for every survey, transaction, inventory lookup and protection check. Authoring/template configuration supplies validated defaults and import metadata, not a competing live coordinate map. Never reorder or compact IDs/slot ranges on restart or when discovering missing containers. Address each item by `(bankId, stallId, storageUnitId, slot)`, and persist its immutable seller/listing/recovery ownership separately. Both chest halves refer to one unit. All 20 stalls must be able to use all 162 assigned slots; no legacy global-array cutoff may make later stalls inaccessible. Saved structure blocks do not carry the account/registry database: export a companion layout manifest, then explicitly rebind a new copy to fresh bank/unit/stall IDs in maintenance. Do not auto-adopt arbitrary decorative chests or copy account ownership from a structure. Builder templates and distributable bank structures must contain empty storage; refuse occupied imported chests pending an audited migration instead of cloning listed stock into a second bank.

* **Storage Invariants & Addon Adapters:** Each stall's three stockroom chests hold its listing stock and related proven recovery items only—never public personal-warehouse deposits or unrelated stall stock. Qualify a bank exclusion adapter for gravestones and other block-modifying addons; they must never overwrite bank fixtures or stock. Verify cross-pack compatibility rather than assuming an API exists. Staff may inspect the room; direct stock editing is restricted to audited maintenance procedures.

## 3. Financial Model & Ledger Invariants
* **Dual-Balance State:**
  * `available`: Spendable liquid coins held in the account.
  * `pending`: Sales proceeds escrowed upon completed trade; strictly unspendable until physically collected at the bank teller.
  * `TotalWealth`: Defined as `available + pending`.
* **Wealth Semantics & Leaderboards:** Leaderboards, bank-card wealth summaries, chat leaderboards, and terminal wealth distribution percentages calculate rankings from `TotalWealth` immediately upon trade completion. Claiming pending funds at a teller transfers balance from `pending` to `available` without modifying `TotalWealth` or leaderboard rank.
* **Card & Teller Interface:** Bank cards and teller displays display `available`, `pending`, and `TotalWealth`. Cards are strictly read-only diagnostics (no remote claims or trades).
  * *Worked Example:* Player with 100 available and 40 pending has 140 TotalWealth. Upon collecting pending balance at teller, the account transitions to 140 available, 0 pending, 140 TotalWealth.
* **Currency Exchange & ATM Operations:** Exchange rate is locked at 1 diamond = 10 coins. Coin withdrawals are issued in physical diamonds in exact multiples of 10 coins. Teller/ATM actions support:
  1. Collect all pending sales coins into available balance.
  2. Deposit diamonds for coins.
  3. Withdraw coins for diamonds.
  4. Query balance / update card.
  5. Recover undelivered purchased items (segregated from coin collection).
* **Trade Execution:** Purchases debit the buyer's `available` coins and immediately credit the seller's `pending` balance, even if the seller is offline. Enforce conserved transfers with durable records and replay tests; collection creates no additional coins.
* **Lifetime Sales:** Tracked as an independent cumulative statistic reflecting confirmed settled trades. If migration data lacks historical scope, it is explicitly labeled as incomplete rather than extrapolated.

## 4. Affected Codebase Files & Ownership
* **Core Ledger & Engine (`core/`):**
  * `core/types.ts`: Retain `coins` as available; extend `AccountRecord` with `pendingCoins: number`. Use consistent field names across all interfaces and read models.
  * `core/storage.ts`: Bump schema to v2, enforce strict integer safety, combined `maxBalance` validation, and reject malformed/missing fields.
  * `core/engine.ts`: Update settlement logic to credit `seller.pendingCoins += price` instead of `seller.coins`.
  * `core/ledger.ts`: Update total calculations, audit journals, and rank tracking against `TotalWealth`.
* **Configuration & Generation Pipeline (`config/`, `tools/`):**
  * New authoring input `config/bank-storage-layout.json`: Surveyed template defaults for 60 paired chest units (both coordinates/facing and assigned stall ID), custom stall blocks, stockroom boundaries, doorway and safe landing; preserve existing stall IDs/ownership and teller positions where possible, expand the installed 18-stall map to 20, and survey/validate all 20 approaches.
  * `tools/prepare_bank.py` and `tools/layout_overlay.py`: Currently generate BOTH `config/bank-layout.json` and `runtime/layout.ts` from the reconstructed structure. Extend that pipeline to consume and validate the new interior input; never hand-edit generated outputs. Change the structure hash only if actual structure bytes change; version/hash the layout and overlay independently.
  * `runtime/layout.ts`: Generated read-only coordinate lookup and layout version stamp.
* **Runtime Services & Protection (`runtime/`):**
  * `runtime/bank.ts`: Replace all hardcoded underground vault coordinates, chunk mappings, barrel checks and protections with the registered bank layout. Implement strict fail-closed chunk and chest-pair validation.
  * `runtime/bank.ts` and, if split out, new `runtime/bank_protection.ts`: Enforce stockroom boundaries, safe return, door permissions, and container/automation protection. Verify Land Claim vertical coverage and public-menu exceptions in game.
* **Inventory Adapter & Builder Assets:**
  * `runtime/escrow.ts`: It independently hardcodes barrel type, underground coordinates, 27-slot arithmetic and `barrelIndex` metadata. Replace these alongside `bank.ts` using a shared `StorageUnit` resolver; do not update only one path. Migrate old slot metadata with physical-item receipts rather than silently reinterpreting it as 54-slot addresses. Extend `core/ports.ts` and listing/delist/foreclosure/recovery calls to pass an explicit stall allocation domain. The installed adapter actually exposes 2,160 physical slots; no `maxEscrowSlots` field exists in the inspected core config. Earlier plan references to a 2,000 active-slot limit are not a verified current config. The new adapter must support all 3,240 physical addresses with existing bounded listing/recovery limits, rather than retaining a truncated global index range.
  * New `runtime/bank_storage.ts` and builder component: manage the operator placement lifecycle, stable IDs, pair validation, setup counts and export/import rebinding. Assign this work with the layout/runtime owner.
  * Behavior/resource packs: custom Market Stall Barrel block and item, Bank Storage Double Chest placement item, component wiring, icons/models/textures, labels and translations. New native custom-container experiments are outside this selected design.
* **UI & Presentation (`gameplay/`):**
  * `gameplay/teller_ui.ts`: Add pending claim actions, diamond conversion flows, and item recovery menus.
  * `gameplay/leaderboard_ui.ts`: Unify duplicate ranking calculations to bind strictly to `TotalWealth`.
  * `gameplay/stall_ui.ts`: Render whole-lot pricing and the seller balance breakdown. Update `gameplay/card_ui.ts`, chat/commands, admin views, diagnostics/exports, runtime/platform interfaces and tests. Integrate the staged truthful placement-error fix in `gameplay/admin_ui.ts`; it passed 116 gameplay checks but is not deployed.

## 5. Storage Migration & Failure Containment
* **Schema Upgrade (v1 $\rightarrow$ v2):** Validate original v1 checksums before normalization, then perform a versioned generation migration setting `pendingCoins = 0`, preserves existing `coins` as `available`, and retains listing ownership, active items, reserves, and flags.
* **Validation & Reserves:** Combined `available + pending` must satisfy `maxBalance` and integer safety. Enforce the EXACT reserve invariant: `sum(all accounts.available + all accounts.pending) = 10 * reserveDiamonds`. Divisibility by ten alone is insufficient; individual account balances need not be multiples of ten. Malformed records halt migration without zero-filling.
* **Claim Execution & Fencing:** Teller claim requests require account concurrency locks, physical proximity checks re-validated post-form submission, and durable idempotent operation records. The existing 100-entry audit buffer is not a permanent transaction archive; unresolved operations and recovery evidence must remain retained independently. Zero-pending claims resolve as harmless no-ops.
* **Administrative Corrections:**
  * `adminGive`: Credits `available` directly.
  * `adminTake`: Enforces dry-run preview, then debits `available` first, cascading to `pending` second against `TotalWealth` while preserving 10-coin reserve multiples. Historical transactions are never retroactively modified.
* **Inventory Recovery Semantics:** If an item delivery fails due to a full inventory, items route to teller recovery. The sale remains valid, and seller pending credit stands. Ambiguous transfers remain fenced pending investigation; block affected pending collection until its entitlement is proven. Preserve existing global read-only freezes where required by engine faults. Ordinary full-inventory recovery alone does not invalidate a completed sale. ItemStack instances are preserved; shulker boxes and bundles remain excluded pending formal qualification.

## 6. Implementation Sequence & Resource Allocation
```mermaid
flowchart TD
    P0["Approved Scope: Freeze Interface Contracts"] --> P1["Phase 1: Backup & In-World Survey"]
    P1 --> P2A["Phase 2A: Core Engine Worker (Isolated Snapshot)"]
    P1 --> P2B["Phase 2B: Layout & Runtime Worker (Isolated Snapshot)"]
    P2A --> P3["Phase 3: Presentation & UI Integration Worker"]
    P2B --> P3
    P3 --> P4["Phase 4: Scratch Clone Integration & Migration"]
    P4 --> P5["Phase 5: Live Dual-Account Commissioning"]
    P5 --> P6["Phase 6: Package & Verify Installation"]
    P6 --> P7["Phase 7: Deploy Designated Test Target"]
    P7 --> P8["Phase 8: Handoff & Later Hosting"]
```

Commission a disposable test copy only after migration and protection checks pass, then perform the two-client trading tests. Keep the target deployment in maintenance until those results pass; no unrelated production world is opened automatically.

* **Resource Caps:** Start with two Gemini High workers in isolated snapshots, ceiling four, 2 GiB process memory per task. The current BDS container is capped at 4 CPUs/4 GiB; schedule engine acceptance runs instead of competing with the live test session. Highest effort: schema/recovery; medium-high: layout/protection; medium: UI/integration. No unmeasured ETA.
* **Worker Allocations:**
  * *Worker A (Isolated):* `core/types.ts`, `core/storage.ts`, `core/engine.ts`, `core/ledger.ts`, `core/ports.ts` and corresponding core tests. Publish the storage-domain contract before Worker B implements its adapter.
  * *Worker B (Isolated):* Interior authoring config, generator/overlay, generated layout outputs, `runtime/bank.ts`, `runtime/escrow.ts`, proposed registry/builder/protection modules, `economy_bp/` and `economy_rp/` builder assets, and corresponding runtime/generator tests. No ownership overlap with Worker A.
  * *Worker C (Downstream after interfaces settle):* Gameplay balance/claim/stall/card/leaderboard/admin/command views and tests. Codex owns integration, generated-file review and final verification.
* **Staging & Packaging:** All migrations and layout generation are verified on a scratch clone before updating canonical files. BDS bundles, addon archives, structure assets, and checksum receipts are compiled cleanly, leaving original baseline archives intact.

## 7. Migration, Risks and Deliverables
The offline upstairs survey and exact-engine native chest alias probe passed; client traversal, claim/menu exceptions and the completed new bank still require full-stack verification. If 60 double chests do not fit safely, stop and present revised capacity/layout; do not overwrite decoration or silently reduce capacity. Validate all 120 chest-block positions and 60 non-aliased storage identities. Removal/movement requires operator maintenance, both halves empty AND no listing, reservation, recovery or incident references; reject removing one half of an active unit. A claimed stall similarly requires a safe unassignment/foreclosure flow before removal. Reassignment to a new account is refused until previous listing stock, reservations and recovery references are safely reconciled and cleared. Recovered items retain their actual account owner; pending earnings remain with the old seller, never transfer with the stall. Former stall owners must still be able to collect their pending earnings at the teller. Do not silently add an extra shared recovery chest pool; unresolved stock blocks reassignment unless a separately reviewed safe handoff is available. Use bounded API chunk loading or return an unavailable message before removing items or money.

Take a stopped whole-world + exact packs/config backup, then inventory existing stock and ledger ownership. Test migration on a scratch copy. Do not remove old stock until source/destination receipts reconcile. Record the saved layout version so an old world cannot silently read new slot coordinates. Before trading opens, rollback can restore the paired snapshot. After new trades occur, freeze and investigate rather than automatically restoring an older backup and losing transactions.

Deliver the updated bank addon, tested BDS bundle, structure/layout assets, checksums, migration/verification receipts and player/operator instructions. Keep the original nine pack archives unchanged and preserve the qualified VCMC Server, claims, border, graves and advancement integrations. No new seed search or production deployment is included.

## 8. Verification & Acceptance Criteria
1. **Schema & Migration:** v1 databases migrate cleanly to v2 on server launch; missing fields or corrupt v2 records cause clean aborts without data corruption.
2. **Economic Invariants:** Verify the exact reserve equation, available-only spending, combined caps, offline sales, duplicate claims, simultaneous purchases/claims, zero pending, admin corrections and restart/failure injection. Claims require the actual bank teller and revalidated proximity; cards/chat cannot collect remotely.
3. **Leaderboard Consistency:** Rankings and percentages use Total Wealth immediately after sales, with deterministic tie-breaking. Collection changes neither wealth, supply, reserve nor rank. Personal screens distinguish available/pending/total and separate lifetime-sales history.
4. **Physical Stockroom & Survey:** All 60 double chests fit upstairs with safe lid/aisle clearance. Prove actual joining and inventory access on BDS 1.26.52.3 before fixing the 54-slot addressing contract: either one qualified shared 54-slot view or a verified logical mapping of two distinct 27-slot API views of a genuinely joined chest. Never count a shared container twice. Test every facing, both halves, boundary slots 26/27/53, chunk boundaries and restart. Unjoined singles, missing/replaced halves, unintended merges, aliases or unloaded chunks must stop affected transactions before mutation. Test cross-stall alias rejection, access to stall 20's third chest and last slot, all 162 slots per stall, all 3,240 global physical addresses, full assigned storage, correct seller credit and old-owner stock/recovery turnover. Capacity checks occur before inventory removal; refuse truthfully when the assigned storage is unavailable, rather than spilling into another stall.
5. **Security & Boundary Fencing:** Unauthorized players cannot open stockroom chest halves, pass locked doors, ender-pearl/chorus-fruit inside, or pipe items via hoppers. Safe-return triggers reliably. Graves cannot overwrite bank blocks.
6. **Live Multi-Account Qualification:** Must pass with `ExultantSiren92` (OP) and `ManualCoin7571` (member): public access, all 20 reachable custom stall barrels, operator-only builder items, placement failure before consumption, duplicate registration, structure+manifest import/rebinding, sale/collection/cancellation, item quantity/metadata, full-inventory recovery, intrusion attempts and restart persistence. Reuse core/runtime/bank/gameplay, generator/packaging and addon regression suites. Record measured tick/interaction performance under comparable load; no invented benchmark results.

Use the existing economy `check.mjs test`, `build`, `validate:pack`, `package`, and `verify:dist` commands, plus the compatibility Python and vendor-script suites and bounded BDS acceptance harness. The redesign needs new regression results; prior counts are only baseline evidence.

## 9. Implementation Gate
User initially approved the plan with 25 stalls, then explicitly superseded that with “or scratch that lets do 3 double chests per player stall, and lets have 20 stalls”. This revision therefore adopts 20 custom stall barrels and 60 configured native double-chest-backed storage units, with three dedicated units per stall. The two-chest intermediate request is superseded. The redesign is not installed. Proceed with the approved survey/migration sequence; material geometry/capacity changes outside it require review. Offline generation checks all 20 approaches; all 20 stalls still require in-game accessibility verification.

## 10. Review Findings and Improvement Choices

The design can work, but physical capacity and the selling model currently do not match. A current lot holds at most one supported native stack. Twenty active lots therefore normally occupy twenty slots, leaving most of each stall's 162 slots spare. Related recoveries also consume slots; there is no fixed partition reserving slots 11–60 or any other range. All 162 addresses remain usable. Per-account recovery limits are record counts, not a guarantee of physical room at a particular stall.

| Issue | Priority | Required resolution |
|---|---|---|
| Existing bank and escrow adapter both assume underground barrels | Blocking | Replace both with the same versioned registry; migrate old physical references explicitly. |
| New completed bank not yet qualified in engine/client | Blocking | Native pair alias probe and offline layout receipts exist; verify generated template, all 60 actual units and player access on the full stack. |
| Separate physical item changes and ledger saves | Blocking | Durable operation evidence, no automatic replay of ambiguous item effects. |
| Recovery stock can outlive a stall's owner | Blocking | Keep the stall DRAINING until old stock and references clear. |
| Land Claim and other scripts can interfere with bank guards | Blocking | Actual full-stack protection tests; direct grave-placement integration. |
| Twenty single-stack listings underuse 162 slots | Gameplay choice | Keep the approved baseline or choose the optional restocking extension below. |
| Old audit history is bounded | Required | Independent lifetime-sales counter, clearly dated history start, retained unresolved receipts. |
| Placement failures previously displayed a misleading chat error | Required | Integrate the staged truthful admin-error patch and retest the actual submenu. |

Recommended choices are proposals, not inferred user approvals:

| Choice | Recommendation and tradeoff | Relative work |
|---|---|---|
| Twenty single-stack whole lots | Keep for the first qualified release; simplest ownership and recovery model, substantial spare capacity. | Baseline |
| Ten product offers with automatic restocking | Best later use of the three chests: repeated identical batches behind ten buttons. Requires additional inventory and failure testing. | High |
| 27 paginated single-stack listings | Simpler alternative to restocking; more separate offers to manage. Retains current whole-lot model. | Medium |
| Multi-stack bulk lots | Defer; useful for wholesale purchases, but partial delivery and recovery become more complex. | High |
| Read-only market directory | Recommend an optional teller search by item/shop that points players to a stall; checkout stays physical. | Low–medium |
| Rent, listing fees, automatic expiry | Leave disabled. Current code has no rent/upkeep system; adding one needs a separate currency and turnover policy. | Separate design |
| Bank-wide no-PvP policy | Optional bank-claim setting; keep separate from player claims whose owners may choose PvP. | Low, compatibility check required |

### Optional automatic restocking: exact extension boundary

If selected, retain ten visible offers per stall. Each offer defines one supported item variant, a fixed batch quantity up to one native stack, and a price of 1–9,999 coins **per batch**. Example: “16 iron ingots — 20 coins; 8 batches in stock.” One purchase buys one batch; mixed-item bulk bundles are excluded.

Add `OfferRecord {offerId, stallId, sellerAccountId, revision, batchQuantity, priceCoins, variantFingerprint, status}` and physical `StockEntry {stockId, offerId, address, quantity, revision}` records. These are a separate schema extension; if v2 has shipped, introduce a tested next schema version rather than rewriting v2 semantics. A fingerprint supports comparison and UI; it is never sufficient evidence to recreate an item. Until metadata equivalence is qualified, restrict restocking to ordinary stackable items; named, damaged or enchanted variants remain individually listed.

Sellers use **Add Stock** at the downstairs stall, choose real inventory stacks, preview quantity and confirm. Reserve space in that stall's A/B/C units, persist intent, move the actual items, verify receipts and commit. Sellers never enter upstairs or manually fill chests. Combine compatible partial stacks only through a separately qualified move with receipts; otherwise keep batches in separate slots. Reject deposits exceeding assigned capacity before removing inventory.

Buying locks the offer, accounts and selected stock entries, rechecks price/revision/batch availability, and reserves the original stock address for possible remainder recovery. Use the same financial and physical protocol as baseline purchases. Subsequent purchases use the next proven batch; no scheduled item spawning. An exhausted offer stays visible as **Sold out**, preserving its settings. Replenishment reactivates it. Repricing applies to future confirmations; stale forms must reconfirm. **Pause**, **Withdraw Stock** and **Remove Offer** stop new reservations and return goods through the same delivery/recovery path. Removal and stall reassignment wait for all references to clear.

Extension acceptance: two buyers competing for the last batch; deposit/withdraw/reprice races; partial stacks; mismatched metadata; full storage; full buyer inventory; disconnects; restart between each external effect; no cross-stall borrowing; offer removal with buyer-owned recovery still present. Implement this branch only if selected, after the baseline economic/protection contracts pass.

## 11. Exact Player and Operator Workflows

| Entry screen | Actions and successful result | Revalidation and failure behavior |
|---|---|---|
| Unowned stall | Show stall number, capacity and **Claim Stall**. Confirm a free claim; ownership comes from the authenticated account automatically. | One stall/account; all three units ready; no old-owner references; concurrent claims serialize. No typed account names. |
| Owner's stall | **List Item**, **My Listings**, **Rename Shop**, **Leave Stall**. Header shows active listings, physical slots used, pending earnings. | Inventory selector chooses a real slot and quantity; validate again after every form. Show explicit whole-lot price and supported metadata before removal. |
| My Listings | Inspect, reprice, or delist a lot. | Revision check prevents a stale reprice/delist racing a purchase. Delisted stock returns to owner or proven owner recovery. |
| Visitor's stall | Browse twenty listings; inspect item name, quantity, price, available balance after purchase, and supported metadata; **Confirm Purchase**. | Same dimension, configured physical reach, bank ready, account and lot revisions, available balance, seller combined cap, real stock and recovery capacity all rechecked. No owner self-purchase. |
| Teller/ATM | Show **Available**, **Pending — collect here**, **Total Wealth**; collect sales, deposit/withdraw diamonds, recover items, view read-only card. | **Collect All Sales Earnings** moves pending into available. Diamond inputs use integer diamond counts so the coin amount is exactly a multiple of ten. Inventory space is checked before diamond withdrawal. |
| Bank card | Display balance breakdown and rank. | Read-only; displayed balances are snapshots refreshed on use, not authority for spending. No remote checkout or collection. |
| Leave Stall | Preview all unsold items and pending recoveries, then stop new sales and enter DRAINING. | Return or retain exact items for their owners. Only an empty, reference-free trio can become VACANT. Pending coins are unaffected. |
| Operator setup | **Survey**, **Get Builder Items**, **Place Empty Layout**, **Check Setup**, **Commission**. Show 20/20 stalls, 60/60 pairs and each failed coordinate/reason. | Actual operator permission rechecked after forms; no destructive terrain clearing. Incomplete setup remains closed. |
| Operator maintenance | Inspect status, migration receipts, blocked operations, storage health, and controlled reassignment. | Staff room access does not authorize editing live stock. Container contents may be changed only by an audited maintenance operation. |

Use an explicit shared **8-block 3D interaction radius**, same dimension and public bank zone, measured from the registered stall or teller and rechecked before mutation. Eight blocks matches current stall checks; the teller needs this dedicated check because the current generic bank guard permits a much larger area. Preserve the existing authenticated account IDs. Display names, item lore, signs and structure labels never confer ownership. Sanitize shop names with the existing 32-character limit and reject control/formatting codes that could spoof system messages.

Closing or cancelling a form performs no mutation. Release UI sessions in `finally`; bounded `UserBusy` retries apply only while opening forms, never to an uncertain transaction. A stale price means “Listing changed—review it again.” Missing/unloaded storage means “Storage unavailable—nothing moved.” An ambiguous effect must show “Transaction held for review” with its operation ID, not claim that nothing moved. Full inventory discovered before checkout should ask the buyer to free space; a proven undelivered remainder after a sale stays buyer-owned in physical recovery and does not reverse seller earnings. There are no automatic refunds for buyer remorse.

Coins are account balances, not new physical coin items. “Collect earnings” credits the spendable balance; withdrawing diamonds is a separate action. Example: seller 50 available + 0 pending and buyer 100 available trade for 30 coins. Seller becomes 50 + 30 = 80 total, buyer becomes 70 total; combined wealth stays 150. Collection makes the seller 80 + 0, with the same rank and reserve.

## 12. Data, Transactions and Runtime Contracts

Before splitting implementation, record these interfaces in `BANK_CONTRACTS.md` (proposed implementation artifact):

| Record/service | Required contract |
|---|---|
| `AccountRecord` | Preserve existing fields and `accountId`; retain `coins`, add `pendingCoins`, independent lifetime-sales counter and history-start marker. All monetary values nonnegative safe integers; combined cap 2,000,000,000. Validate aggregate arithmetic for safe-integer overflow too. |
| `BankRegistry` | Bank ID, schema/layout version, dimension, origin, half-open bounds, lifecycle status, stall locations, A/B/C unit identities, doors, safe landing, manifest hash. Existing stall IDs remain stable; labels 01–20 are presentation. |
| `StorageUnit` | Unique unit ID, owning stall ID, both native chest coordinates/facing, qualified slot mapping. Resolve/validate on access; a cached “joined” flag alone is insufficient. |
| `StockAddress` | `(bankId, stallId, unitId, slot0to53)` plus layout generation. No ownership inferred from flat index or nearest stall. |
| `LotRecord` | Preserve lot ID, seller account, price, quantity, preview, revision and lifecycle history. Reference its physical address via escrow metadata. Mark SOLD rather than immediately deleting evidence. |
| Recovery | Separate actual owner from storage's assigned stall. Record source lot/op, real address, known remainder and status. A blocked diamond-dispense liability may have no physical item; never treat it as collectible stock. |
| Escrow port | Explicit allocation domain and reservation before inventory removal; inspect/deposit/withdraw/rebind operations return proof or uncertainty. Rebinding listing stock to recovery can retain its address. No silent global allocation fallback. |
| Operation evidence | `opId`, operation type, involved account/lot revisions, source/destination addresses and counts, expected ledger generation, durable phase, effect receipts and final outcome. Keep unresolved records independently of the 100-entry audit history. |

One shared wealth helper serves engine rankings, UI and exports. Sort total descending, then stable account ID for deterministic ties; define empty-economy percentages as zero. Lifetime sales increments exactly once for settled sales and excludes deposits, admin gifts and earnings collection. Migration starts a clearly labeled “tracked since” counter unless complete prior trade evidence can be proved.

Preserve current limits of **50 recovery records per account**, **1,000 globally**, and **30,000 bytes per serialized shard**, while additionally checking actual free capacity in the assigned trio. Those limits do not reserve slots for a particular owner and must never justify borrowing another stall's storage.

Transaction sequence: (1) collect and sort account/stall/lot/storage lock keys; (2) recheck authorization, revisions, proximity, capacities and readiness under those locks; (3) persist intent and physical reservations; (4) perform the qualified external item effect and record its observed result; (5) commit balanced ledger changes and status exactly once; (6) release only reservations proven unnecessary. Never hold these locks while awaiting user forms. Teller collection has no physical item effect but still uses account locking and a durable idempotent operation. A known purchase remainder uses the reserved originating slot before it can be reused.

On restart, compare operation receipts, ledger generations and observed inventories. A single empty/occupied slot does not prove the entire transaction. Finalize, compensate or no-op only a proven state. Otherwise quarantine affected references, retain any necessary global gateway freeze, and require evidence-based resolution. Never replay item creation, charge twice, or reconstruct an item from its preview. If operation storage is exhausted, reject new mutations before external effects rather than evicting unresolved evidence.

Bank states: `SETUP -> VERIFYING -> READY`, with `MAINTENANCE` for planned edits/migration and `BLOCKED` for unresolved integrity failures. All mutations require READY except explicit maintenance operations. Reopening a migrated bank verifies its occupied stock against receipts; emptiness is required only for fresh placement/import. Stall states: `VACANT -> OWNED -> DRAINING -> VACANT`; DRAINING can persist across restarts and cannot transfer old items or earnings to a new owner.

## 13. Physical Implementation Details and Compatibility Gates

Treat the bank bounds as half-open: `[origin, origin + (33,32,37))`; last included block is `origin + (32,31,36)`. Derive actual protected buffers separately. Survey upstairs floor, door, support, lid clearance and a connected walkway to each chest pair. Generate coordinates, facing, stall approaches and safe landing into the authoring input; the proposed room arrangement is twenty labeled storage groups A/B/C, with precise positions chosen from the survey rather than guessed here.

Builder protocol: choose stall first, reserve next A/B/C, then recheck OP and placement conditions; persist placement intent; place through the engine-qualified joining method; verify actual pair; register; consume the item at most once. If normal placement does not join reliably, qualify an **empty** native pair template. On failure, revert only unchanged empty blocks created by this intent; preserve surrounding blocks. Refund only a recorded consumed item, at most once. Ambiguity locks setup for review. Repeated clicks, disconnects and a restart after either half must not create duplicates or untracked stock containers.

The offline generator creates/validates template assets and both generated layout outputs; it does not edit the live world. Runtime setup imports the empty template and manifest or performs resumable empty batch placement using the same registry checks. Manual builder tools provide customization and repairs; the user need not manually wire sixty chest pairs. Export only an empty bank with no live stock. Never overwrite a populated bank with the whole structure template.

Compute chunks with floor division of actual world coordinates, including negatives. A 33×37 footprint occupies 9–12 horizontal chunks depending on alignment, before any extra safe points/buffers. Qualify bounded ticking-area APIs against the pinned target and quotas. Load only required areas and report failures before transactions; no uptime guarantee. Use indexed coordinate lookups and touched-slot checks; propose maintenance auditing at at most 54 slots per five ticks, reducing the batch if measured tick impact requires it. Boundary checks inspect players each tick, not all storage slots.

Block access denial is immediate even if a player reaches upstairs between position checks. Add spawn/dimension checks and a one-tick location fence; do not claim a universal pre-teleport cancellation API. Verify the landing is loaded, passable and inside the enforced world border. If no safe return is available, close entry/trading and alert staff without looping teleports into danger. Test doors, pearls, chorus fruit, portal arrivals, reconnecting upstairs, and both chest halves. OP commands and trusted third-party script writes are outside this fence's guarantees.

Survey preexisting hoppers, hopper minecarts, rails, pistons and other item-moving mechanisms; prevent new ones in the required extraction/movement envelope. A post-theft scan is insufficient. Commissioning requires a demonstrated guard/buffer arrangement preventing extraction, explosions and movement. Restrict raw chest interaction for operators too while READY. Land Claim must cover the whole vertical bank and allow only public menu dispatch; player claim preferences must not weaken bank protection.

Patch the **actual grave-placement path**, not merely player block events, to honor an authoritative versioned bank exclusion. Survey external grave-safe candidates; handle occupied points, concurrent deaths, unloaded locations and border restrictions while preserving all death items, ownership and reusable keys. An unavailable cemetery does not authorize deleting loot or inventing a bank recovery warehouse. Qualify a lossless vendor-supported fallback before opening the bank; otherwise this is a commissioning blocker. Regression-test world-border behavior, normal player claim policies, advancements, grave ownership and the actual VCMC Server integration.

## 14. Execution Schedule, Evidence and Release Runbook

These are ordered work packages, not elapsed-time estimates. The prior approval remains valid for baseline implementation. Options from section 10 stay disabled unless selected.

| Phase | Input, owner and dependencies | Output and exit gate |
|---|---|---|
| 0 — Reconcile and freeze contracts | Codex; current Git, staged admin patch, qualified stack and approved scope | `BANK_CONTRACTS.md`; account/storage/operation interfaces agreed, writable ownership separated. No duplicate workers. |
| 1 — Backup, survey, probe | Codex + bounded High worker; stopped paired world/config/pack backup, disposable clone | `BANK_SURVEY.json`, `CHEST_API_PROBE.json`, baseline timing receipt. Verified 60-pair fit, joining, non-alias mapping and protection feasibility. No guessed coordinates. |
| 2A — Core migration and money | Worker A; phase-0 contract plus phase-1 physical semantics | Strict v1/v2 parsers, pending collection, total rankings, journal/recovery/turnover changes; focused core failure-injection tests pass. |
| 2B — Layout, assets and storage | Worker B; same frozen contract, measured layout | Generated template/manifest, builder assets/registry, 3,240-address adapter, protections; generator/runtime/placement tests pass. |
| 3 — Gameplay integration | Worker C after A/B interfaces settle; Codex owns runtime wiring and vendor grave adapter | Complete mobile UI flows and staged admin-error fix; no conflicting ownership, UI/permission tests pass. |
| 4 — Scratch migration | Codex; integrated candidate, paired backup | `BANK_MIGRATION_RECEIPT.json`: old/new generations, every item's source/destination/owner, before/after totals, unresolved entries. No opening with unknown stock or missing owners. |
| 5 — Full-stack qualification | Codex + OP/member devices; disposable migrated candidate | `BANK_ACCEPTANCE.json`, logs and mobile results for matrix below. Reboot tested; exact qualified packs recorded; human-only checks visibly pending until performed. |
| 6 — Package and test installation | Codex; qualified code/assets | Economy `.mcaddon`, BDS deployment bundle, empty bank structure+manifest, hashes, rollback and player/operator guides. Verify install into a separate empty test world before release. |
| 7 — Deploy to designated test target | Codex; candidate acceptance and scheduled restart | Stopped backup, exact candidate installed in maintenance, reconciliation/commissioning, then reopen and smoke-test both accounts. No unrelated production deployment. |
| 8 — Handoff and later hosting | Codex; deployment receipt | Updated handoff, remaining limitations, repeatable new-seed setup and Ubuntu transfer instructions. No unfinished human checks described as passed. |

Migration order is explicit: validate original v1 checksums; stage v2 account generation with pending zero; build and validate empty destination units; precompute per-stall capacity/ownership mapping; transfer with persisted per-item receipts; verify source/destination and exact global reserve equality; publish the matched schema/layout generation; retain old evidence until reconciliation passes. A per-stall overflow or orphan historical recovery stops migration even if another stall has free space. On interrupted migration resume from receipts in maintenance. Do not open trading merely because the schema version was written.

Existing `coins` and reserve stay unchanged through migration. Keep existing account IDs, old stall identities and listing ownership. Old recoveries with no current stall need an audited resolution before allocation; do not scatter them into newly free stalls. Preserve old stock until a verified destination receipt permits its removal. Before any post-migration trade, the paired stopped snapshot is the rollback unit. After trades, freeze and reconcile; restoring only an older ledger or world would break item/money consistency.

For the eventual **god seed**, the user selects the seed and bank location, then uses operator **Place Empty Bank** and reviews the obstruction/claim preview. Runtime loads the prebuilt empty structure, imports its manifest with fresh world registry IDs, verifies the 20/60 checklist, binds teller/protection/grave-safe points and commissions. Layout compilation happens during pack build, not as a manual in-game step. A new world starts with new accounts and no imported test balances. Existing-economy transfer to a new seed is a separate audited migration, not structure placement.

Moving the same world from the Mac Docker server to Ubuntu is different: gracefully stop the source, copy the whole persistent BDS directory with exact packs, world database, properties, allowlist, permissions and scoped script configuration, verify hashes, start one pinned-version instance in maintenance, reconcile and test. Preserve the registry and balances rather than rebinding fresh identities. Configure the Ubuntu connection separately; copying the world does not automatically reproduce the Mac's Tailscale endpoint. Never run two authoritative copies accepting trades.

## 15. Verification Checklist and Completion Definition

| Area | Required pass cases and recorded evidence |
|---|---|
| Schema | Valid v1; corrupted v1 checksum; missing/malformed v2 pending; negative/overflow balances; interrupted generation switch. Preserve all existing flags and references. |
| Money | Offline seller, combined cap, available-only spending, claim twice, claim racing sale, move away before submit, zero pending, adminGive/adminTake, exact reserve equality. Rank ties and zero-total percentages deterministic. |
| Item fidelity | Ordinary, named, enchanted, damaged, lore-bearing and supported custom items retain qualified metadata; unsupported items rejected before removal. Shulkers/bundles remain excluded. |
| Concurrency/recovery | Two buyers/one lot, repricing/delisting race, full inventory and known remainder, disconnects, bounded recovery capacity, failure after every save/item effect. Ambiguous states remain fenced without fabricated compensation. |
| Turnover | Abandon/foreclose with stock; former owner offline; buyer-owned recovery in old stall; restart while DRAINING; no new owner until physically/reference clear; former owner still collects pending coins. |
| Storage/builders | All facings and both halves; slots 26/27/53 and Stall 20 C53; all 3,240 addresses; duplicate/fourth unit; adjacent/unjoined singles; missing/unloaded half; repeated placement, disconnect and failed second half; safe removal/import/export. |
| Protection/addons | Member versus OP; doors/teleports/reconnects, both-half access, preexisting and new automation, explosions, full claim height/public menus, grave relocation including blocked destinations; existing border/claims/graves/advancements/VCMC regressions. |
| Mobile UI | Both named accounts; close/cancel/back, UserBusy, truthful submenu errors, price/quantity readability, listing and teller success, separate coin/item recovery, restart persistence. |
| Performance | Same hardware, world, packs and load before/after; record p50/p95 transaction and tick timing, memory, watchdog/errors. Exercise 400 active lots and all addresses. Separate network/form latency from server work; qualify audit batching without invented speed claims. |
| Distribution | Manifest dependencies/UUIDs, custom textures/names/components, resource-pack download on both devices, original archive hashes unchanged, VCMC Server rather than obsolete World variant, no probe pack in release. |

Run the existing suites from repository root, plus the new focused cases above:

```sh
node server-addons/economy/tools/check.mjs typecheck
node server-addons/economy/tools/check.mjs test
node server-addons/economy/tools/check.mjs build
node server-addons/economy/tools/check.mjs validate:pack
node server-addons/economy/tools/check.mjs package
node server-addons/economy/tools/check.mjs verify:dist
python3 -m unittest discover -s server-addons/compatibility/tests -p 'test_*.py'
node --test server-addons/compatibility/tests/grave_owner_test.mjs server-addons/compatibility/tests/advancements_profile_test.mjs
```

The existing `check.mjs test` already includes core, runtime, bank, gameplay and packaging runners; do not rerun identical suites without a new change/failure. Budget each future acceptance command explicitly; reuse the current 120-second command limits, 4-CPU/4-GiB BDS cap and approved bounded probe envelope. Schedule scratch BDS testing instead of competing with live device sessions. Model workers stay High, isolated and 2 GiB each, with no model deadline under repository policy. No new performance results or redesign test results exist from this documentation review.

Completion requires all baseline phase gates, actual two-device evidence, migration reconciliation, installable verified artifacts and clear operator instructions. Planning completion alone does not mean the bank addon is built or installed.

### Review provenance

Gemini High source critiques `55e5d5bf50e8` and `9b5a05e1272d` completed successfully; their raw outputs are retained with a warning that recommendations required correction. Draft writer `5d6014e937a1` completed its document-shape check, but its full rewrite was **not adopted**: it invented feature approvals/ETAs and unsafe stocking, migration and recovery behavior. This specification retains the previously reviewed plan and integrates independently corrected detail. `bank-plan-inputs/review-resolution.txt` records the accepted findings and rejected assumptions.

Microsoft documents chest inventory access through [BlockInventoryComponent](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/blockinventorycomponent?view=minecraft-bedrock-stable) and container slot/transfer methods through [Container](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/container?view=minecraft-bedrock-stable). Those references support using native inventories; they do not establish joined-chest mapping on this pinned BDS version or atomicity with the ledger. Phase 1 supplies that engine-specific evidence.
