# Central Bank & Player Economy — full implementation and release plan

Revision 2 • 2026-10-24 • Gemini High critiques reconciled; proposed for implementation approval

## 1. Outcome and scope

Build the complete native Bedrock economy addon, not a reduced MVP: centered bank placement, two-layer protection, diamond/coin teller, persistent player shops, offline seller payments, chat and physical leaderboards, floating display, portable bank card, stock recovery, administrative tools, and milestone #8. Deliver installable behavior/resource packs together as `Central_Bank_Economy.mcaddon`, separate `.mcpack` files, BDS installation ZIP, source, reproducible build instructions, and verification report.

Implementation phases are dependency order, not feature deferrals. Completion means every feature below is implemented and tested on the repository's server target. A package that builds but has untested gameplay or missing integrations is a release candidate, not a completed server-ready delivery.

This document authorizes nothing by itself. After the reviewed plan is approved, implement and package within its scope. Live-server installation, world replacement, public hosting, seed searches, and restarting existing services are separate from building/testing the pack.

## 2. Repository contract and compatibility

The user confirmed that current repository specifications and `SERVER_SETUP_GUIDE.md` apply.

| Setting | Required target / evidence |
| --- | --- |
| Edition/runtime | Bedrock 26.52, BDS **1.26.52.3**; README and MASTER_SEED_BLUEPRINT |
| Host | Bedrock Dedicated Server, 15–20 active players; max-players=25 for admin capacity |
| World | 2048×2048 Overworld, 1024×1024 Nether; certified centroid CX,CZ supplied at installation |
| Gameplay | Survival, normal difficulty, tick-distance=4, online-mode=true, allow-list=true |
| Cheats | Production guide says allow-cheats=false; preserve this unless an explicit incompatibility is resolved |
| Existing Script API evidence | Repository BDS extraction manifest pins @minecraft/server **2.10.0**; use as starting compatibility evidence, not proof of every economy API |
| Claims | The Land Claim Addon by **NasaRemix & Areed**, Overworld only, no-teleport policy |
| Advancements | **BedrockAdvancements by myGen**, existing Server Milestones pack with seven milestones |
| Other required coexistence | myGen World Border, VCMC, Raiyon's Dynamic Light, Clear Glass, DevAV Brewing Guide |
| Optional coexistence | Effect99 GraveStones; PnTMC Twixxel's Stalkers |
| Existing bank | `server-addons/economy/economy_bp/structures/bank.mcstructure` exists; proposed 33×32×37 dimensions still require parsing and in-game verification |

Do not use the creative/cheats-enabled, one-player extraction POC configuration as production configuration. Reuse its pinned BDS runtime only in disposable test worlds. No predictor/native seed-search changes.

Phase 0 records exact installed third-party pack versions, UUIDs, hashes, licenses, API dependencies and pack order. The setup guide identifies addon names but is not proof that their binaries or integration APIs are installed. Inspect available local assets; if required packs are unavailable, continue independent work and record the exact outstanding integration dependency. Never fabricate event names or mark an untested adapter working.

Pin compatible TypeScript declarations, build tooling, @minecraft/server-ui and manifests after checking the actual BDS runtime. No automatic game/API upgrade or experiments toggle. Latest web documentation may describe APIs newer than the pinned runtime.

### Compatibility decisions that must be settled in Phase 0

- **Chat aliases:** retain `!rich`, `!leaderboard`, `!balance`, `!bal`, `!bank`, `!shop` in the feature requirements. Test chat interception on the pinned version; current documentation labels `chatSend` pre-release. Also provide namespaced `/economy:*` commands and UI entry points. If exact bang aliases need experimental APIs, report the conflict and obtain a choice before claiming full feature completion; do not silently remove aliases or enable experiments.
- **Cheats/operator access:** verify supported custom-command permissions and `cheatsRequired:false`, including non-player command origins. Use Script API operations where supported. Test placement and maintenance with production cheats disabled; if unsupported, document the smallest required setup change for approval.
- **Claims:** inspect supported per-location/public interaction exceptions. Public UI access must coexist with denied physical container access. A generic “trust every player with containers” setting is unacceptable. If a bridge/patch is necessary, identify exact version, license and owned patch before implementation.
- **Milestones:** inspect actual registration/award API and pack format. Add #8 without replacing #1–7. A local completion flag alone does not satisfy the external advancement integration.
- **Persistence:** prove real ItemStack escrow, reconnect identity and save/restart behavior before depending on them. No claim of database-style atomic commits across Bedrock inventories and properties.

## 3. Pack architecture and file ownership

All new implementation is rooted at `server-addons/economy/`. Codex integrates changes; workers use isolated snapshots and do not edit primary or third-party installations.

```text
server-addons/economy/
  package.json, package-lock.json, tsconfig.json
  src/
    main.ts, config.ts, capabilities.ts
    core/identity.ts, ledger.ts, storage.ts, transactions.ts, audit.ts, locks.ts
    bank/placement.ts, registry.ts, protection.ts, teller_ui.ts, card.ts
    shop/chest_interceptor.ts, escrow.ts, claim_ui.ts, owner_ui.ts, buyer_ui.ts
    shop/recovery.ts
    leaderboard/registry.ts, chat_commands.ts, screen_display.ts
    integrations/land_claim.ts, advancements.ts
    admin/commands.ts, diagnostics.ts
    ui/forms.ts, text.ts
  economy_bp/
    manifest.json, pack_icon.png
    structures/bank.mcstructure
    scripts/main.js                 # compiled bundle, no TypeScript at runtime
    items/bank_card.json
    entities/                      # teller/display/escrow only if required by proof
  economy_rp/
    manifest.json, pack_icon.png
    textures/item_texture.json, textures/items/bank_card.png
    entity/, models/, render_controllers/, textures/entity/  # as used
    texts/en_US.lang, texts/languages.json
  config/server.example.json, bank-layout.json, compatibility-lock.json
  tools/                          # build, validate, package, isolated BDS harness
  tests/unit/, tests/integration/, tests/bedrock/
  docs/INSTALL.md, PLAYER_GUIDE.md, ADMIN_GUIDE.md, RECOVERY.md
  dist/                           # generated deliverables and checksums
```

Additional owned documentation: this plan, `reviews/economy-plan-2026-10-24/`, the economy-specific additions to `SERVER_SETUP_GUIDE.md`, and factual `CODEX_HANDOFF.md` updates. Preserve inherited dirty files. No source reset, commits, pushes, unrelated cleanup, binary overwrite, or edits to existing catalog processes.

Use stable pack/module UUIDs across updates; namespace IDs and property keys with `economy`. Record schema/build versions and compatibility hashes. Inspect and preserve the existing structure file; transformations, if necessary, produce a separately identified copy with provenance.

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

## 6. Implementation sequence and assignments

| Phase | Work and dependencies | Owner / complexity | Exit evidence |
| --- | --- | --- | --- |
| 0. Capability and asset proof | Pin target/addons; parse bank; prove exact items, identity, UI interception, permissions, chat aliases, claim exceptions, advancement API, persistence boundaries | Codex; bounded Gemini High review; high uncertainty | COMPATIBILITY.md with tested API/module versions, structure dimensions, actual adapter contracts, resolved incompatibilities |
| 1. Build skeleton and data core | After 0; manifests, TS bundle, schema, identity, ledger, locks, journal/recovery, audit, escrow capacity | Codex core integration; high | Focused unit/failure tests; reproducible pack boots without content errors |
| 2. Bank and protection | After 0/1; placement, layout registry, claim integration, hazards, teller/display identity | One Gemini High worker may own bank placement/protection/layout files; medium/high | Disposable-world placement/restart/protection tests; no unauthorized access |
| 3. Exchange and shops | After 1 and usable bank harness; teller/card, listing/claim/buy/recovery/admin flow | Codex mutation core; one worker may own UI-only modules under frozen interfaces; high | Race/rollback/offline payout/item fidelity tests; complete money conservation report |
| 4. All social features | After 3 contracts; chat aliases/broadcasts, terminal, hologram, card visuals, #8 adapter, operator UI | One bounded worker on leaderboard/integration files; medium | Feature matrix and actual advancement/claim coexistence evidence |
| 5. Integrated qualification | After 2–4; production settings/full addon stack, failures/restarts, controller/touch checks, load limits | Codex independent checks; optional Gemini High final review; high | Every release acceptance row passes or explicit blocker recorded |
| 6. Packaging and handoff | After 5; mcaddon/mcpacks/BDS ZIP/checksums/docs/update guide/install test | Codex; low/medium | Clean rebuild and import, installation guide, final report and recovery exercise |

Use at most four Gemini workers total concurrently, only where useful, explicit High reasoning, isolated snapshots including required uncommitted assets, nonoverlapping ownership, exact allowed commands/checks. Core interfaces must be frozen before parallel UI work. Codex owns integration, consequential design decisions and independent verification. This is a substantial multi-phase addon project, not a single-file script.

Proposed execution resource limits: one disposable BDS instance at a time; at most 4 BDS CPU threads and 4 GiB memory; at most 5 GiB new scratch/artifacts excluding already-installed runtime/dependencies; 30 minutes aggregate automated BDS qualification plus a 15-minute soak, including failures. Individual unit/build checks bounded to 120 seconds. Stop and report before exceeding budgets. Gemini model execution retains repository no-model-deadline policy; no duplicate tasks on poll timeouts. No live-server load generation. Manual multiplayer tests depend on actual connected test clients and are reported separately.

## 7. Verification and release acceptance

Unit tests validate pure rules and failure transitions; they do not replace Bedrock gameplay tests. Qualification has two explicit gates: (A) automated unit and headless real-BDS script tests, and (B) a staged client checklist with at least two real authenticated test players for concurrent UI/inventory cases plus controller/touch coverage. Both are required for server-ready certification. A headless command does not log in real players, and mocked player tests cannot satisfy gate B. Use the real pinned BDS and disposable worlds. Reuse installed runtime if present; no new seed search. Capture logs, source/asset hashes, test matrix and exact configurations.

| Area | Required acceptance |
| --- | --- |
| Build/install | Locked clean build; valid manifests and unique UUIDs; correct JS entry/dependencies; archives import; BP/RP linked; no new content errors |
| Structure | Actual bank dimensions, all block states/interior preserved; exact centroid offsets; correct ground placement; interrupted/double setup does not overwrite a commissioned bank |
| Claims/protection | Full addon stack; survival break/place/explosion/bucket/fire/piston/hopper/minecart tests; no vanilla stock access; public teller/shop/terminal UI still works; maintenance restricted |
| Currency | 1→10 and 10→1 exactly; remainder, zero, large amount, cap/overflow, full inventory, changed inventory while form open; total/reserve reconciliation |
| Identity/offline | Rejoin, death/respawn, full restart and offline sale preserve owner/account; name changes tested if feasible or explicitly documented; no online selector needed |
| Shops/items | Claim race, ten-listing limit, price bounds, stack quantity, exact names/lore/enchantments/damage/books/maps/container contents; no removal of rejected items |
| Concurrency | Two buyers/one lot, buy vs delist/reprice/abandon/foreclose, two simultaneous debits, double-click/replayed form; one valid outcome and correct totals |
| Failures | Inject exception at each mutation boundary; disconnect/death, unload, save/restart, controlled process termination in disposable BDS; no blind retry of ambiguous delivery |
| Recovery | Pending intents reconcile before trade; quarantine/administrator resolution exercised; full recovery storage fails safely; no stock drops or overwritten items |
| Leaderboards | Online+offline top 5/top 3/full list, ties, zero supply, percentages, private own-rank line, listing total, broadcast throttling and 30-second floating refresh |
| Card/teller | Persistent protected teller; real custom card/icon; reissue cooldown; region restriction; no remote mutations; cloned card grants no authority |
| Milestones | Real BedrockAdvancements/Server Milestones integration awards #8 once after first successful listing; #1–7 unaffected; unavailable adapter reported rather than mocked as complete |
| Admin | Member/forged request denied; correct operator and console authorization; validated amounts/IDs; audit, maintenance and foreclosure confirmation work |
| Performance | Proposed target: economy script work p95 under 2 ms/tick and no economy-caused watchdog warnings under 20-player-equivalent bounded interaction load; report actual players versus simulated service calls, hardware and instrumentation |
| Client experience | PC and at least one controller/touch client; clear text, no raw IDs, readable glyph fallback, all forms cancel safely, no RP collisions |
| Update/restore | Upgrade keeps UUIDs/balances/stock; reject unknown schema; restore whole matching world+packs backup and reconcile; never restore ledger independently of items |

Do not claim a synthetic 20-account test proves 20 networked clients. If the pinned runtime lacks usable tick profiling, measure/report the supported observables and resolve the performance gate explicitly rather than inventing timings. No broad benchmarking of unrelated search/catalog services.

## 8. Reproducible build and deliverables

Implement these commands in the addon package (these are planned interfaces, not commands that exist today):

```sh
cd server-addons/economy
npm ci
npm run typecheck
npm test
npm run build
npm run validate:pack
npm run test:bedrock          # isolated test root, pinned BDS only
npm run package
npm run verify:dist
```

`package` does not touch a server. `test:bedrock` refuses a production world path, uses distinct ports and its own temporary root, and terminates only its owned BDS process. It validates a manifest of runtime/pack hashes. Offline builds/tests must clearly distinguish mock results from actual BDS/client results.

Deliver:

1. `dist/Central_Bank_Economy.mcaddon` containing both correctly packaged packs.
2. `dist/economy_bp.mcpack` and `dist/economy_rp.mcpack`.
3. `dist/Central_Bank_Economy_BDS.zip` with pack directories, example world registration/configuration, guides, and any permitted integration companion/patch. Never replace existing world pack lists wholesale.
4. `dist/SHA256SUMS` and build metadata with source, structure and dependency hashes.
5. Complete source/lockfile, installation/player/admin/recovery guides, compatibility record and release test report. Source archive if useful for transfer.
6. Milestone #8 integration artifact and exact required external pack versions; do not redistribute third-party addons without permission/license.

Installer accepts centroid and reviewed groundY at setup time; no rebuild just to change the final seed's center. Unconfigured pack starts in maintenance mode with clear setup instructions. Resource-pack requirements and pack order are explicit. No external paid service or separate economy database is required.

## 9. Installation, backup and operations

Document how to stop the target BDS for a consistent complete-world backup, copy the new packs, merge UUID/version registrations, apply config, start, review content logs, place/commission bank, test with operator and member, then open trading. Do not use a plain live directory copy as proof of a consistent economy backup. Include pack versions and world data together; inventory, escrow and ledger must restore to the same point.

Maintain a bounded audit history with safe pruning only after reconciled checkpoints and backed-up recovery evidence. Never prune unresolved intents/entitlements. Set storage warning thresholds and stop accepting new listings before escrow/recovery exhaustion. On corruption, disable mutations and preserve evidence. Recovery guide states how to inspect, reconcile, restore and reopen without issuing duplicate refunds.

Live installation is a separate concrete action after artifacts/tests are available. Preparing the pack does not authorize wiping worlds, enabling cheats/experiments, patching installed external packs, stopping unrelated services or public deployment.

## 10. Approval boundary, unresolved risks and completion

The requested revision includes all features and the execution path to the entire pack. Approval of this reviewed plan authorizes phases 0–6 in owned files and disposable test environments under the stated budgets. If capability proofs reveal incompatible requirements (notably bang-chat aliases, protected interaction integration, exact item escrow or advancement API), bring a specific supported alternative and its effect for decision; do not quietly trim features.

Remaining environment inputs are concrete installed third-party pack versions/files, final centroid/ground placement for deployment, and access to actual Bedrock test clients. The plan uses the repository's existing specifications, not a newly chosen server setup. Final centroid is not needed to build an installable configurable pack; actual addon APIs and client testing are needed to certify integration.

Release is complete only when every required feature has implementation and corresponding evidence, all blocking failures are resolved, artifacts rebuild/import, and docs/recovery instructions match the delivered pack. If client/addon access is unavailable, deliver the built release candidate with an explicit outstanding verification list; do not call it fully tested.

## 11. Evidence and references

Repository inputs: `README.md` (runtime pin), `MASTER_SEED_BLUEPRINT.md` (world/community contract), `SERVER_SETUP_GUIDE.md` (BDS configuration/addon stack/milestones), `src/seed_search/realm/bds_tools/manifest.json` (existing 2.10.0 dependency), existing bank.mcstructure (unverified dimensions). Repository source is authoritative for desired target; actual BDS behavior determines support.

Official API documentation checked 2026-10-24; validate against pinned runtime, since online stable pages can advance:

- [Execution privileges](https://learn.microsoft.com/en-us/minecraft/creator/documents/scripting/execution-privilege?view=minecraft-bedrock-stable): before-event mutation restrictions.
- [ActionFormData](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server-ui/actionformdata?view=minecraft-bedrock-stable): async forms and restricted-execution prohibition.
- [ItemStack](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/itemstack?view=minecraft-bedrock-stable): item cloning/properties; no general documented lossless JSON codec.
- [Container](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/container?view=minecraft-bedrock-stable): actual stacks, transfer operations, addItem remainder.
- [Entity](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/entity?view=minecraft-bedrock-stable): opaque entity ID intended to persist across world loads.
- [ScoreboardObjective](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/scoreboardobjective?view=minecraft-bedrock-stable): identity/string participants rather than requiring online selectors.
- [Block dynamic properties](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/blockdynamicpropertiescomponent?view=minecraft-bedrock-stable): block entity storage has a documented small per-pack budget; not a suitable universal listing database.
- [WorldBeforeEvents](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/worldbeforeevents?view=minecraft-bedrock-stable): check event availability, including pre-release chatSend status.
- [Custom commands](https://learn.microsoft.com/en-us/minecraft/creator/documents/scripting/custom-commands?view=minecraft-bedrock-stable) and [CustomCommand](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/customcommand?view=minecraft-bedrock-stable): namespacing, permission levels and cheatsRequired.

## 12. Independent critique disposition

Two complementary read-only Gemini High reviews completed (core: `167ae76fc45f`; feature/delivery: `5b6ba5b8354e`), both process exit 0, no denied actions, no edits and no runtime checks. Codex independently reconciled their findings; detailed evidence and decisions are in `reviews/economy-plan-2026-10-24/REVIEW.md`. Added explicit capacity limits, generation validation, account-binding recovery, bank-local loaded escrow, quarantine rules, owned-entity reconciliation and separate automated/client acceptance gates. Rejected unsupported API/storage guarantees, timeout-based automatic restitution, unproven custom-block bypasses and silent removal of requested aliases or milestone integration. Phase 0 must settle actual runtime/addon compatibility; no implementation or gameplay verification has occurred.
