# Central Bank & Player Economy — full implementation and release plan

Revision 1 • 2026-10-24 • Proposed for implementation approval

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

Use a versioned world-property ledger for account balances, stalls, listing metadata, reserve counters and operation records. Small shards have validated byte budgets below the pinned API's limits; never store the whole economy in one unbounded JSON property or in each chest. Scoreboard `economy_coins` is a derived display mirror, rebuilt from the ledger. External scoreboard edits never silently mint or destroy ledger balances.

Account keys are opaque persistent IDs proven across reconnects/restarts on this BDS version. Keep last-known display names separately; names are not ownership credentials. Do not call player.id an XUID or parse its structure. If the runtime fails the identity proof, resolve the mapping before economy activation. Store offline accounts in world state, not only player properties; seller payout requires no connected entity or online selector.

Logical records:

- Account: account ID, last-known name, nonnegative integer coins, revision, completion flags.
- Bank: schema/placement version, dimension, origin/bounds, structure hash, commissioned status.
- Stall: ID, block/sign locations, owner ID, sanitized display name, revision, listing IDs.
- Listing: ID, seller ID, stall ID, price, count, escrow slot/reference, preview metadata, revision, state.
- Operation: unique ID, type, affected accounts/listings, before/after revisions, transfer observations, status and recovery reason.
- Recovery entry: owner ID, operation ID, real escrow item reference, reason, disposition.

Balances and arithmetic are bounded integers (default per-account cap 2,000,000,000 coins, also respecting scoreboard range). Reject overflow, fractions, NaN, negative values and malformed state. Server sums use validated safe arithmetic. Storage-full or corrupt state disables new mutations with an actionable admin diagnostic; it never wipes accounts to “repair” them.

### Economic rules

- Exactly **1 diamond = 10 coins**, no fees or passive interest.
- Deposit consumes ordinary `minecraft:diamond` items and mints ten coins per diamond; minimum one diamond. Reject custom-named/lore/dynamic-property diamonds unless an explicit preservation policy exists.
- Withdrawal burns ten coins per diamond; minimum ten coins; remainder stays in the balance.
- Track `reserveDiamonds` as a **virtual redemption reserve**, not fictional physical chest contents. Starting reserve/supply are zero unless an audited migration sets both.
- Normal operations preserve `sum(account balances) = 10 × reserveDiamonds`. Purchases only transfer coins. Pending operations track their liabilities and are excluded from clean “all reconciled” status.
- Admin give/take are recorded issuance/redemption adjustments; unrestricted unbacked grants are not the default. Proposed give/take amounts must be multiples of ten and change the virtual reserve consistently; reject insufficient balance/reserve. Corrections to broken transactions use a distinct reviewed recovery action.
- The display says “Coin balance” and “Diamond equivalent,” not total inventory net worth. Supply includes offline accounts; system/display scoreboard rows are excluded.

### Exact item escrow

Public wall chests are UI entry points and are never the authoritative stock store. Hold the actual ItemStacks in protected, persistent escrow containers, addressed by stable slots; clone/move through supported APIs rather than reconstruct arbitrary stacks from JSON. Phase 0 chooses the storage form (protected inaccessible vault containers or verified custom inventory entities) based on item fidelity, hopper/piston isolation, chunk loading and restart evidence. It must fit inside the allowed world and have bounded capacity.

Release qualification includes names/lore, damage, enchantments, books, maps, potions, custom properties, and supported nested-storage items. Preview metadata can be incomplete without altering the stored item. Unsupported item types are refused **before removal** and listed explicitly; no silent flattening. This is a broad-item shop requirement, so any material item-category exclusion is a disclosed acceptance issue, not an invisible shortcut.

### Transactions and their limits

One mutation gateway handles deposit, withdrawal, list, buy, cancel, abandon, foreclosure, recovery claim and admin adjustment. UI code cannot edit balances or inventories directly.

1. On final confirmation, reacquire player/container, validate account, permissions, dimension/proximity, inventory, listing/stall revisions and capacity. Never trust a form snapshot.
2. Acquire bounded account/listing/escrow locks in deterministic order; reject duplicate requests and stale listings. No awaited UI inside a lock.
3. Record the operation intent and affected revisions. Perform supported inventory/escrow and ledger changes with checked results and explicit state transitions; no unconditional “success” after a caught error.
4. Commit logical debit/credit/listing ownership together in a validated ledger generation where feasible; update the scoreboard/display only as derived state. Preserve enough previous state for recovery.
5. Release locks in finally paths; emit receipts only for committed results. Deferred UI and notifications cannot repeat the transfer.
6. On startup, reconcile pending operations **before opening trading**. Replay only steps proven not to have occurred. Ambiguous inventory delivery or inconsistent world/player saves goes to quarantine and admin reconciliation; never automatically refund and redeliver both.

Bedrock exposes no general durable transaction spanning player inventory, world properties and container persistence. A journal alone cannot promise power-loss exactly-once delivery. Phase 0 must demonstrate the actual failure boundaries. Acceptance is no silent value creation/destruction in tested cases, ordinary failure recovery, and fail-closed quarantine for uncertainty. Catastrophic storage loss uses a consistent whole-world backup. Do not market this as universally “dupe-proof.”


## Gameplay scope summary
All features required: 33x32x37 centered bank, claims plus script protection, 1 diamond=10 coins teller, 10 listings/stall at 1..9999 coins per lot, offline seller credit, recovery/foreclosure, top5 chat/top3 hologram/full terminal leaderboard, read-only bank card, BedrockAdvancements milestone8. Full item fidelity and races/restart fault tests gate release. All phases end in mcaddon, mcpacks and BDS zip; significant implementation waits user approval. Review core architecture and feasibility, not omitted UI prose.
