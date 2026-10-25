# Five-feature economy expansion — implementation plan

Status: proposed, 2026-10-25. User approved decisions 1–8 from the discussion, then public completed-sale chat, prevention of repeat announcement attempts, and fixed-quantity listings from seller-assigned bank inventory. Scope now is specification/plan delivery only. See REVISED_FEATURE_SPECIFICATION.md for the exact contract.

## Objective and acceptance

Deliver withdrawal fees, fractional seller tax, safe online transfers, read-only market directory, persistent private sales history and exact-bundle auto-restock, with public advancement-style completed-sale announcements. Preserve balances, account UUIDs, native ItemStacks, buyer recovery rights and all unrelated dirty work. Each phase must pass its tests before dependent integration. No feature code or live release is authorized by this planning task.

The revised specification is authoritative for economics and behavior: C+B=10R; 11 coins per withdrawn diamond; seller tax carry modulo20; free available-to-available online payments; approved territory; exact seller item/quantity/price; three existing chest pairs per stall; no duplicate public dispatch attempts, with accepted crash-loss risk.

## Live-source reconciliation and baseline

- Primary HEAD a5374ea3d2a2b21729fc9adbd7309dad8c761ee1 has extensive inherited changes, including untracked economy sources. Snapshot file hashes, not HEAD alone, identify the implementation baseline. Preserve edits to portable items, HUD, grave bridges, cards and bank placement.
- Existing source uses economy schema2, strict C=10R invariant, explicit account property reconstruction and operation allowlists. RegisteredStorage journals 60 native pairs; upstairs storage is existing escrow. buyLot sells one whole lot and changes status to SOLD without decrementing count. canMutate includes local bank radius and must not gate remote card/pay access directly.
- Existing typecheck, core/runtime/bank/gameplay and packaging checks already exist. The review's mock probe demonstrates integration gaps; it does not test new features. Reuse prior reports and establish current regression baseline once after implementation approval, before edits. Record any preexisting failures separately.
- Current services and disposable device-test world must remain untouched during source work. No seed searches, harvesting, deployment, commits or pushes.

## Architecture and file ownership

All paths below are under server-addons/economy/. New filenames are proposals and must follow repository conventions when integrated.

| Work package | Files / owner | Responsibilities |
|---|---|---|
| A: persistent contracts | Codex integration owner: src/core/types.ts, ledger.ts, storage.ts, engine.ts, core/index.ts; new core/sales.ts and core/restock.ts | Schema3, accounting, tax carry, withdrawal units, transfers, sale lifecycle, templates, recovery links and typed operations. One writer controls shared engine/schema files. |
| B: registered stock | Storage owner: src/core/registered_storage.ts, ports.ts; src/runtime/bank_storage.ts, inventory.ts; storage/recovery tests | Stock journal2, role/entitlement mapping, admission/retrieval, exact matching, split/rebind intents, fingerprint evidence, cross-store migration. Contract changes to shared types go through owner A. |
| C: player flows | UI owner: src/gameplay/teller_ui.ts, stall_ui.ts, card_ui.ts, chat_and_commands.ts, types.ts; new directory_ui.ts, transfer_ui.ts, receipts_ui.ts, restock_ui.ts, sale_notifications.ts | Fee confirmation, validated transfer gateway, searchable read-only directory, stock menus, private history and public notification pump. |
| D: runtime/integration | Codex: src/runtime/bank.ts, platform.ts; src/gameplay/index.ts, validation.ts, wealth_hud.ts, admin_recovery_tools.ts, blocked_recovery_review.ts; docs and release evidence | Separate remote health gates from physical proximity; wire callbacks/pumps and source bindings, recovery completion proof, session/HUD behavior, final validation and release preparation. |

These are logical ownership boundaries, not worker dispatch authorization. Default implementation owner is Codex unless the user selects an offload mode. If offloaded, use isolated snapshots with exact owned paths/commands, prepared dependencies/generated directories and explicit preflight. Never assign concurrent writers to engine/types/storage or overlapping tests. Do not change external advancement/grave/landclaim code merely to broadcast sale chat.

## Ordered phases

### Phase 0 — Establish and freeze contracts (small / low resource)

After final plan approval, hash affected dirty files and run npm run typecheck plus npm test once from the economy package. Capture config versions, pinned dependencies and disposable BDS qualification commands without starting services. Review maxLotsPerStall as currently configured; preserve it rather than introducing a different limit from old prose. Freeze typed v3 metadata, receipt, lifecycle, template and stock-port interfaces.

Acceptance: reproducible baseline, declared file ownership, known preexisting failures, complete dependency and output-path setup. If a new gameplay restriction or broader release action becomes necessary, present it before making that change.

### Phase 1 — Accounting and migrations (medium / highest correctness importance)

Implement separate tax/fee burn totals and safe C+B=10R diagnostics. Extend v3 load/save and validators for accounts, templates, sale lifecycle and operations. Support old schemas and preserve strict legacy invariant checks. Plan stock-journal mapping interfaces but keep restock disabled until its separate migration qualifies. Include new fields in checksum/shard budgeting and immutable-generation recovery; reject unknown new-schema states.

Acceptance: v1/v2 -> v3 exact preserved balances/lots/recoveries; fresh v3; round trips; missing/negative/overflow counters; fixed literal-version validators; failed publication/readback; restart from retained generation; downgrade rejection. Existing backed admin give/take and pending collection preserve the new equation. No silent repair of corrupt source data.

### Phase 2 — Monetary operations (medium)

Implement explicit withdrawDiamonds units with fee receipts; audited fractional sale tax and net-cap checks; durable transfer with request IDs and readiness on both accounts. Create SaleRecord during buy's financial commit, retain HELD versus COMPLETE state, and link all recovery claims to original sale. Preserve native delivery/quarantine behavior and never repeat charges on resolution. Update operation retention so pending lifecycle evidence is not pruned with the bounded audit history.

Acceptance: balances10/11/21/22; reserve/capacity constraints; ambiguous/partial withdrawals; sales prices1/19/20/21/99/100; seller carry19 with price1; split-sales equivalence; sender funds and recipient combined cap; self/multitarget/offline/replay denials; save failures before/after intent and final generation. Reinitialization must show either a committed result or an explicit held operation, never an inferred retry.

### Phase 3 — Registered buffer and exact-bundle restock (large / critical path)

Implement journal2 role/owner/template bindings, cross-store migration evidence, dedicated buffer admission/retrieval and full-item fingerprints. Map legacy listing/recovery stock without moving real items. Implement atomic logical role transitions for whole bundles and phase-journaled native moves for split/consolidated bundles. Preserve leftovers and combined-stock counts across all three pairs. Tie template creation/repricing/disable/foreclosure to revisions and listing capacity. Wake restock after known-safe events; hold ambiguous effects and preserve buyer entitlements.

Identity qualification is a mandatory early spike in this phase: verify native equality for stackable stock and a proof strategy for distinct item types using real original handles/bindings. User has not approved a stackables-only limit or individual special-item queue. If the pinned API cannot prove the requested item's identity, report the concrete case and obtain a decision before claiming full support. This does not block the well-defined carrot/fixed-bundle path.

Add reference-safe terminal lot retirement and a bounded current stall.lotIds index; receipts live independently in account snapshots. Implement one StockReturnRecord per draining stall for seller buffers (up to162 bindings), claimable at the teller one native stack at a time. Keep buyer recovery limits unchanged. Preserve protected stock while an offline seller is absent; release only after every entitlement is collected/resolved and native containers are proven empty. Preflight active-lot recovery quota before beginning closure; buffer manifests avoid generating162 ordinary recovery entries. HELD is the default for any interrupted multi-slot move: no automatic roll-forward/rollback/reuse.

Acceptance: 16-carrot/40-coin template with stock64 permits four full purchases; stock10+6 across pairs permits one; stock10 stays unavailable until replenished; leftover counts exact. Another seller's stock, recovery stock and unknown items never count. Test owner offline, simultaneous buyers, stale confirmations, template edits, listing limit, full containers, unload/reload, every source/destination write interruption and role-map persistence failure. Test10,000 successive sales without a growing stall index; full162-buffer closure with ordinary recovery count50, restart midway through return collection and eventual stall release. Damaged/named/enchanted/dynamic-property mismatches cannot substitute. Run native joined-container tests; mocks alone are insufficient.

### Phase 4 — Player interfaces and read-only discovery (medium; can overlap phase3 after contracts freeze)

Update teller/card/balance displays and fee review, implement quoted-name !pay and namespaced slash/card transfer paths, extract remote mutation readiness, retain physical gates. Add ten-result directory pages with metadata/enchantment search, categories, location and stale results. Add private receipt history and claim-before-display unread summaries. Owner menus select/deposit/retrieve buffer inventory and show enabled/waiting/held state with exact price/quantity. Recheck player, identity, revision and access after every await.

Acceptance: cancelled/busy/stale forms; escaped names; strict amounts; recipient disconnect/changes; same sender territory on all paths; maintenance/fencing; recipient elsewhere online still receives payment; no remote purchase; no account creation for read-only browse; five-entry history plus eight-unread-sale summary; no repeat automatic notices; new sales during acknowledgement remain unread. Embed receipt snapshots in AccountRecord so unrelated1,000sales and SaleRecord pruning cannot erase them. Define separate canBrowseRemote/canTransferRemote gates and the explicit category precedence from the spec. Add return-stock access for DRAINING stalls. Preserve portable-item exclusions, existing milestones and HUD notices.

### Phase 5 — Public sale announcements (small–medium; depends on sale lifecycle/recovery)

Wire sale_notifications pump through startGameplay. Announce the approved buyer/item/count/seller/gross message to all online players after committed COMPLETE. Keep pending messages when no audience exists. Persist/read-back ATTEMPTED before broadcast, then never retry it. Sanitize all names and item text and preserve completion order. Limit to one claim/send per tick and at most one notification generation commit per tick, none when idle; profile and document a lower dispatch rate if the full-ledger commit cannot meet the tick budget. This corrects the initial eight-per-tick proposal and bounds the one-at-a-time claim loss window. Link proven remainder claims to sale completion; generic admin dismiss/resolve and write-offs never assert delivery. Keep private unread receipts independent of public chat markers. WorldStoragePort provides property publication/read-back, not a disk-flush receipt: qualify restart behavior and do not promise deduplication after a world rollback loses that marker.

Acceptance: one send attempt per clean sale; zero for failures/held/stock refills; one eventual attempt after proven recovery; zero replay on UI reopen/restart with the saved marker retained; failure to save claim sends zero; crash after a retained claim sends zero on restart (accepted loss); send exception never reverses sale or triggers another attempt; tax/net/balances absent; two viewers see same completed-sale message. Validate maximum one saveAll per notification tick and zero idle commits, with realistic full-state timing. Notification pump must not starve gameplay; no Discord/advancement dependency.

### Phase 6 — Integration, release candidate and user qualification (medium)

Codex reviews all source patches against declared ownership and matching preimage hashes. Run package-level npm run typecheck, npm test, npm run build, npm run validate:pack, npm run package and npm run verify:dist. Extend actual-source core/runtime/bank/gameplay tests, plus migration/phase-fault fixtures; do not replace meaningful failures with mocks that omit the behavior. Measure bounded restock/pump work with full configured stalls and lifecycle capacity; no long seed campaigns or claimed server throughput improvement.

Prepare a concrete disposable pinned BDS test release only after the user authorizes that test-server action. Qualify real joined chests, item fidelity, restock while seller offline, mobile forms, no-cheats non-OP /pay, two-client public chat and crash claim policy. Source/automated acceptance may complete earlier, but label client qualification pending until actually executed. Production installation/world migration/restart requires separate explicit authorization of the reviewed release and paired backup procedure.

## Independent tasks, dependencies and resources

Critical chain: contracts -> economy migration -> sale lifecycle/monetary engine -> stock migration/restock -> complete integration. Directory/receipt/transfer UI can overlap stock implementation only against frozen contracts. Chat pump can be developed independently after COMPLETE/HELD/ATTEMPTED semantics and hooks are fixed, then tested with actual engine/recovery transitions. Shared tests require the same ownership discipline as source.

Relative effort: storage migration/restock is the largest and highest-risk work; monetary/schema changes next; UI is medium; chat is small-medium because it spans recovery and crash handling. Use existing pinned Node/TypeScript/esbuild dependencies; initial source suites need no running BDS. Bound each automated command by existing runner time limits (typically120s), retain logs and account for real source/metadata UTF-8 limits. With offload, model timeout remains disabled by repository policy; acceptance commands retain their independent limits. Parallelism only where ownership is disjoint, at most four Gemini workers; no worker assignment is implied now.

## Consequential risks and decisions

1. Accepted announcement loss window: durable ATTEMPTED precedes nontransactional chat send; never claim exactly-once client receipt.
2. Source/economy/stock journals are different persistence boundaries. Missing proof holds affected operations; do not blindly replay native moves.
3. Distinct item identity is not fully observable for every Bedrock item. Qualify and report unsupported cases; no silent substitutions or unapproved stackables-only policy.
4. Current admin recovery distinguishes reconciliation from physical proof. Extend recovery delivery linkage without weakening operator checks or releasing buyer stock into buffers.
5. Remote card/pay geography is broader than local canMutate. Extract health gates; preserve physical banking/protection gates.
6. Five receipts do not bound pending notifications or recovery. Proposed lifecycle cap1000, preflight refusal at capacity, bounded shard/pump work and conservative pruning prevent silent drops.
7. New plan limits/categories are engineering proposals for final approval; approved fees, fixed bundles, territory and chat privacy remain fixed.

## Review record and final gate

The original review is REVIEW.md and Gemini ec599cd28959. Fresh revised-plan reviewer9f1d1dc69638 completed SUCCEEDED, Gemini3.8FlashHigh/effortHigh, process0/denied[]/changed[]/checks[]. Codex reconciled all six findings against source; PLAN_CRITIQUE.md records accepted fixes, duplicate clarifications and corrected worker claims. No acceptance tests for unimplemented features are claimed. At delivery, present final phases, assignments, important critique resolutions and remaining identity/physical qualification limitations for user approval before coding, as required by project AGENTS.md.
