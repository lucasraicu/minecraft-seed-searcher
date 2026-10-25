## 4. Data, currency, identity and recovery contracts

### Authoritative state

Use a versioned world-property ledger for account balances, stalls, listing metadata, reserve counters and operation records. Small shards have validated byte budgets below the pinned API's limits; never store the whole economy in one unbounded JSON property or in each chest. Each published ledger generation records schema, revision, shard references and integrity checks; readers validate the full generation and reject partial or mixed generations. Generation publication is an application consistency mechanism, not an engine durability guarantee. Preserve previous generation and operation evidence until safely reconciled. Scoreboard `economy_coins` is a derived display mirror, rebuilt from the ledger. External scoreboard edits never silently mint or destroy ledger balances.

Account keys are opaque persistent IDs proven across reconnects/restarts on this BDS version. Prefer a pack-owned account UUID persisted on the player and indexed in world state if that mechanism passes the persistence proof; retain the tested platform identity as a binding where available. A missing or conflicting binding is a recovery case, never automatic reassignment by display name. Keep last-known display names separately; names are not ownership credentials. Do not call player.id an XUID or parse its structure. If the runtime fails the identity proof, resolve the mapping before economy activation. Store offline accounts in world state, not only player properties; seller payout requires no connected entity or online selector.

Logical records:

- Account: account ID, last-known name, nonnegative integer coins, revision, completion flags.
- Bank: schema/placement version, dimension, origin/bounds, structure hash, commissioned status.
- Stall: ID, block/sign locations, owner ID, sanitized display name, revision, listing IDs.
- Listing: ID, seller ID, stall ID, price, count, escrow slot/reference, preview metadata, revision, state.
- Operation: unique ID, type, affected accounts/listings, before/after revisions, transfer observations, status and recovery reason.
- Recovery entry: owner ID, operation ID, real escrow item reference, reason, disposition.

Balances and arithmetic are bounded integers (default per-account cap 2,000,000,000 coins, also respecting scoreboard range). Reject overflow, fractions, NaN, negative values and malformed state. Server sums use validated safe arithmetic. Phase 0 records verified per-property limits and measured total bytes without assuming an undocumented universal world quota. Set total property budget and active-account/stall/listing/recovery/journal caps from the validated bank layout and a worst-case occupancy fixture. Global active listing capacity is registered stalls × 10; prove enough protected slots for every active lot plus reserved recovery/headroom. Warn at 80% of the configured operational budget and reject growth before the hard limit. Keep bounded JSON initially; adopt a compact codec only if measured limits justify its added complexity. Storage-full or corrupt state disables new mutations with an actionable admin diagnostic; it never wipes accounts to “repair” them.

### Economic rules

- Exactly **1 diamond = 10 coins**, no fees or passive interest.
- Deposit consumes ordinary `minecraft:diamond` items and mints ten coins per diamond; minimum one diamond. Reject custom-named/lore/dynamic-property diamonds unless an explicit preservation policy exists.
- Withdrawal burns ten coins per diamond; minimum ten coins; remainder stays in the balance.
- Track `reserveDiamonds` as a **virtual redemption reserve**, not fictional physical chest contents. Starting reserve/supply are zero unless an audited migration sets both.
- Normal operations preserve `sum(account balances) = 10 × reserveDiamonds`. Purchases only transfer coins. Pending operations track their liabilities and are excluded from clean “all reconciled” status.
- Admin give/take are recorded issuance/redemption adjustments; unrestricted unbacked grants are not the default. Proposed give/take amounts must be multiples of ten and change the virtual reserve consistently; reject insufficient balance/reserve. Corrections to broken transactions use a distinct reviewed recovery action.
- The display says “Coin balance” and “Diamond equivalent,” not total inventory net worth. Supply includes offline accounts; system/display scoreboard rows are excluded.

### Exact item escrow

Public wall chests are UI entry points and are never the authoritative stock store. Hold the actual ItemStacks in protected, persistent escrow containers, addressed by stable slots; clone/move through supported APIs rather than reconstruct arbitrary stacks from JSON. Phase 0 chooses the storage form (protected inaccessible vault containers or verified custom inventory entities) based on item fidelity, hopper/piston isolation, chunk loading and restart evidence. It must fit inside the allowed world and have bounded capacity. Co-locate escrow and recovery storage with the bank interaction area and check every required chunk/container at commit. Shops exist only in the bank; the remote card is read-only, so no remote stock mutation or permanently ticking remote vault is required. If bank storage is unavailable, refuse/defer before mutation; admin recovery also waits for loaded storage. On startup, defer physical reconciliation until relevant chunks are available and keep affected trading closed. Do not add a ticking area merely on the assumption that unloaded containers lose persisted contents.

Release qualification includes names/lore, damage, enchantments, books, maps, potions, custom properties, and supported nested-storage items. Verify transfer semantics before choosing move versus copy-and-clear; never clear a source twice after a transfer API already moved it. Inspect exposed metadata and use in-game reopen/use checks for payloads that the API cannot fully inspect. Preview metadata can be incomplete without altering the stored item. Unsupported item types are refused **before removal** and listed explicitly; no silent flattening. This is a broad-item shop requirement, so any material item-category exclusion is a disclosed acceptance issue, not an invisible shortcut.

### Transactions and their limits

One mutation gateway handles deposit, withdrawal, list, buy, cancel, abandon, foreclosure, recovery claim and admin adjustment. UI code cannot edit balances or inventories directly.

1. On final confirmation, reacquire player/container, validate account, permissions, dimension/proximity, inventory, listing/stall revisions and capacity. Never trust a form snapshot.
2. Acquire bounded account/listing/escrow locks in deterministic order; reject duplicate requests and stale listings. No awaited UI inside a lock.
3. Record the operation intent and affected revisions. Perform supported inventory/escrow and ledger changes with checked results and explicit state transitions; no unconditional “success” after a caught error.
4. Commit logical debit/credit/listing ownership together in a validated ledger generation where feasible; update the scoreboard/display only as derived state. Preserve enough previous state for recovery.
5. Release locks in finally paths; emit receipts only for committed results. Deferred UI and notifications cannot repeat the transfer.
6. On startup, reconcile pending operations **before opening trading**. Replay only steps proven not to have occurred. Ambiguous inventory delivery or inconsistent world/player saves goes to quarantine and admin reconciliation; never automatically refund and redeliver both.

Bedrock exposes no general durable transaction spanning player inventory, world properties and container persistence. A journal alone cannot promise power-loss exactly-once delivery. Phase 0 must demonstrate the actual failure boundaries. Acceptance is no silent value creation/destruction in tested cases, ordinary failure recovery, and fail-closed quarantine for uncertainty. Lease expiry or the presence of an escrow item alone is not proof that delivery did not occur; neither may automatically reopen a listing or refund it. Quarantine should isolate affected accounts/listings where consistency permits, with a visible incident ID and admin resolution steps; only global corruption closes the whole economy. Catastrophic storage loss uses a consistent whole-world backup. Do not market this as universally “dupe-proof.”

## 5. Complete gameplay specification

### A. Centered bank placement and commissioning

Parse bank.mcstructure, verify dimensions/palette/entities and load it in the pinned BDS. For verified 33×32×37 size with no rotation, place minimum corner at `(CX-16, groundY, CZ-18)`; inclusive bounds end at `(CX+16, groundY+31, CZ+18)`. Store dimension `minecraft:overworld` with every coordinate.

An operator placement tool imports centroid, checks world border/height, terrain clearance, liquids, existing builds and required chunks, then previews bounds and receives an explicit placement confirmation. Choose groundY from a whole-footprint survey, not one center block. Foundation/entrance adaptation must be inspected. Do not automatically overwrite terrain or flatten unrelated buildings.

Placement is idempotent and initially uncommissioned. Register teller, terminal, signs and all stall coordinates as structure-relative offsets in bank-layout.json, verified against the actual interior. Reserve escrow space without disrupting the bank. A commissioning checklist verifies protection and integrations before enabling money/shop mutations. Startup validates the saved placement and repairs only explicitly safe display entities; it never reloads the whole bank or destroys stock. Movement/replacement requires maintenance mode, backup and separate admin confirmation.

A documented manual `/structure load` path remains available where permitted, but manual placement must be followed by registration/commissioning. Relative offsets assume the executing position is the intended centroid; installer commands use absolute coordinates and the verified structure identifier.

### B. Dual-layer protection and public interaction

Layer 1: permanent administrative “Central Bank” claim covering the building plus a justified protective buffer. Respect the server's Overworld-only and no-teleport policies. Verify actual addon permissions rather than assuming an admin-claim API exists; ship an adapter or exact manual configuration instructions as supported.

Layer 2: dimension-aware Script API guards for all supported break/place, explosion and relevant interaction paths. Include outside-to-inside piston/hopper/minecart access, fire/lava/water, buckets, mob damage, end crystals/TNT/creepers, sign editing, teller/display displacement and unauthorized maintenance. Some hazards require layout buffers or addon configuration because a cancellation event may not exist on the pinned API. Test every claimed protection; unsupported protection is a release blocker.

For registered shop chests/terminal, cancel vanilla interaction and defer the custom form to an allowed execution phase. Do not uncancel another pack's event. Unregistered containers retain the normal claim policy. Restrict real escrow/admin recovery storage even when the public bank is open. Admin bypass requires operator authorization plus explicit maintenance mode; it is not granted by a name or spoofable item.

### C. NPC teller and bank card

Persistent, identifiable, immobile teller using the compatible NPC/entity implementation proved in Phase 0. Detect by registered identity/location, not name alone. Protect it from survival damage and displacement. On interaction offer:

1. Deposit Diamonds: inventory count, positive quantity selector, confirmation showing diamonds and coins, then revalidate at commit.
2. Withdraw Diamonds: quantity up to floor(balance/10), reserve/capacity checks, confirmation and exact delivery.
3. Wealth Registry: opens the full leaderboard terminal view.
4. Issue Bank Card: issue/reissue the custom item if inventory capacity permits, with bounded cooldown.
5. Recover Items: retrieve pending returns safely; keeps recovery discoverable.

Zero diamonds/insufficient balance use explanatory messages, never an invalid empty slider. Full inventory refuses the exchange; no item drops. Account operations use the interacting player's identity.

`economy:bank_card` has a real BP item definition, RP texture atlas entry, 16×16 icon and localized name. Item use opens balance and the player's active listings read-only anywhere inside the configured 2048×2048 Overworld. No remote deposit, withdrawal, buying, listing, stock collection or teleportation. Outside this region/dimension give a clear message. Cards contain no balance or authority; copying/losing one cannot transfer account ownership. Issue policy and death behavior are documented.

### D. Wall-mounted shop chests

Each pre-registered chest has a stable stall ID and sign above it. Block coordinates plus dimension identify it; no invented invisible block tag requirement. Use single chests or explicitly handle double-chest halves and pairing prevention. Public chest inventories remain empty/inaccessible and cannot receive/extract shop stock through automation.

- **Unclaimed:** first successful claim transaction wins; sanitized shop name, owner recorded, sign updated. Default one stall per account, configurable by admin. Names max 24 visible characters; strip formatting/control codes. No automatic teleport or claim fee.
- **Owner:** view stock, up to **10 active listings per stall**, recorded gross sales, set prices, delist, rename and abandon. List a selected inventory stack/quantity at an integer price **1–9999 coins for the entire offered lot**; show quantity and total explicitly. Partial purchases are not implied. Listing removes exactly that quantity into escrow only after capacity checks. Repricing increments revision; stale buyer forms fail cleanly.
- **Buyer:** paginated catalog, item name/quantity, accessible metadata including enchantments, exact total, confirmation, then purchase. Prohibit self-purchases; owners use delist. Successful sale transfers coins to the seller's persistent account immediately even offline and gives the buyer the exact item once, or a recorded pending entitlement if a post-commit delivery cannot safely finish.

Full inventory is determined by actual compatible stack space and capacity, not merely zero empty slots. Refuse before debiting when space is insufficient; never drop paid goods on the ground. Handle addItem leftovers explicitly.

Signs show available/claimed status, shop name and owner without leaking internal IDs. Sign failure does not corrupt ownership; stale signs are repaired from authoritative state. Menus handle disconnect/death, movement out of range, busy/cancelled forms, removed blocks, chunk unload and expired sessions.

### E. Abandonment, foreclosure and recovery

Abandonment closes new purchases and serializes against in-flight purchases. Unsold lots move to owner recovery entitlement; return directly only when delivery is safe. Release the stall after every lot has a durable owner/recovery reference. Full/offline inventory never causes drops or discarded items.

Operator `!shop unclaim <stall_id>` / slash equivalent has a preview of owner, stock and pending transactions. Move unsold goods to protected **admin recovery barrel storage**, retaining original owner and operation IDs. A full barrel aborts or uses reserved protected overflow; it cannot overwrite another player's goods. Manual barrel access requires maintenance and audited reconciliation; normal recovery is through the admin UI to preserve ledger consistency. Claiming a return uses the same transaction/recovery rules as buying.

### F. Chat wealth registry, terminal and floating display

- `!rich` / `!leaderboard`: public top five, coin balances, diamond equivalents and total circulating coins; cooldown/rate limiting prevents spam. Requester's balance and rank go privately to that player, not into a single shared “Your Wealth” line visible to everybody.
- `!balance` / `!bal`: private balance and pending recovery status.
- Periodic public broadcasts: configurable, default every 30 minutes, only when players are online; enable/disable admin setting.
- In-bank lectern/terminal: registered block opens paginated all-account rankings including offline accounts, own rank, percentage of total coin supply and total active listings. Zero supply shows 0%, ties use shared rank with stable account-key ordering for display.
- Lobby hologram: top three and circulating coins/virtual diamond reserve, refreshed every **30 seconds** while loaded, plus prompt refresh after important balance changes with debounce. Use a verified invisible immobile armor stand or purpose-built protected display entity if needed for reliable multiline text. This is a floating display, not a promise of an unsupported web-like screen.

Use cached derived rankings invalidated by ledger changes; no per-tick sorting or entity spawning. Chunk unload/reload does not duplicate teller/hologram entities. Reconcile entities by pack-owned type/tag plus bank identity; never sweep/delete untagged armor stands or another pack's entities. Clip/sanitize display lines and use a tested glyph fallback. The floating display is derived; the ledger remains authoritative. Text remains legible with controller/touch input and the server's RP stack.

### G. Advancement integration

Add **Milestone #8: “Open for Business”** to the existing Server Milestones tab. Trigger exactly once when the player's first listing commits successfully, not when a form opens or an aborted stock transfer occurs. Keep #1–7 unchanged. Store an award-pending flag and retry the verified external integration on rejoin/reload without duplicating reward effects. Reconcile the setup guide's “Signature 7” wording to eight. No fabricated scriptevent names or unsupported Java advancement JSON in the Bedrock pack.

### H. Administrative operations

Provide permission-checked aliases and namespaced slash commands/UI for bank status/setup, give/take, shop foreclosure, maintenance enable/disable, audit/reconcile, recovery list/resolve and display repair. Preview destructive operations and require confirmation bound to the operator/request revision. Log actor, amount/items, before/after values, reason and operation ID. Validate every invocation channel; console/server operations and player operations have distinct origin checks. Never interpolate shop names into command strings.

Expose diagnostic state: versions, commissioned bank, claim integration, ledger schema, supply/reserve reconciliation, pending/quarantined operations, escrow occupancy, recovery capacity and recent errors. Ordinary players cannot access hidden escrow or grant themselves admin permissions.

