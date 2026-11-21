# Five-feature economy plan review

Reviewed 2026-10-25 (America/Los_Angeles). Verdict: revise before implementation.
Scope: specification and current source review; no feature implementation, pack rebuild, live deployment or server changes.

Input: `/Users/lucasraicu/.gemini/antigravity/brain/74de8286-6925-4c07-8111-12952f97f9f1/5_FEATURE_SPECIFICATION.md`.
`INPUT_SPEC.md` preserves its 160 lines; SHA-256 `4bbba9c16e6022db5810e2881412088c662e2ee227ea2a1ebd7f6ce036260e21`.
All specification line references below refer to that copy. Source paths are relative to the repository.
The document calls the features approved; this review does not establish implementation approval.

## Findings, ordered by priority

### 1. P1 — Coin burns break the monetary invariant and prevent startup

Spec lines 25–31 and 46–50 debit more circulating coins than the corresponding reserve reduction. `src/core/ledger.ts:93–107` currently requires circulating available plus pending coins to equal ten times reserve diamonds. `src/core/engine.ts:207` rejects a mismatching ledger before startup reconciliation. (Source paths in this report are under `server-addons/economy/`.)

A 100-coin sale with five coins burned leaves a five-coin deficit against that invariant. An 11-coin withdrawal reduces liabilities by 11 and reserve value by 10, creating a one-coin deficit. This is a missing architectural change, not a reason to remove the integrity check.

Specify the accounting model first. For the described operations, one coherent candidate is `circulatingCoins + cumulativeBurnedCoins = reserveDiamonds * 10`, treating the excess backing as non-spendable bank surplus. Define how admin reserve adjustments, migration, diagnostics and future surplus withdrawals affect it. Persist and validate all terms as safe nonnegative integers. Do not add a second surplus term without defining whether it is already included in reserveDiamonds.

Acceptance: deposits, taxed sales, fee withdrawals, pending collection and transfers preserve the chosen equation before and after restart; corruption still fails closed.

### 2. P1 — The file map omits the schema and recovery changes needed to retain these features

Spec lines 11–15, 31, 50 and 91 introduce monetary metadata, receipt history and new mutations without a persistence migration. Current schema is v2 (`src/core/storage.ts:19`). Engine commit serializes explicit fields (`src/core/engine.ts:329`); metadata has no burn counter (`src/core/storage.ts:52`). Account validation reconstructs a whitelist that drops `recentSales` (`src/core/storage.ts:469`). New operation types such as TRANSFER or RESTOCK_AUTO are absent from the deserializer allowlist (`src/core/storage.ts:601`).

Add a versioned migration covering both supported legacy schemas, default burn totals and receipt state to zero/empty only for genuine legacy records, validate bounds and names, extend operation types and recovery/fencing, and atomically publish the new generation. Reject malformed new-schema fields rather than treating them as legacy defaults. Define downgrade/rollback restrictions after new transactions occur. Include `core/storage.ts`, `core/types.ts`, `core/ledger.ts`, engine loading/commit and migration tests in the map.

Acceptance: legacy v1/v2 load, v3 round trips, interrupted migration, unknown operations, bad burn totals and oversized/invalid receipt fields. The current-source probe demonstrates discarded new fields and refused reload of a new operation type.

### 3. P1 — Restock can consume escrow or recovery stock unless ownership is redesigned

Spec lines 105–111 treat upstairs A/B/C chests as a separate buffer. They are already the authoritative physical escrow: `src/runtime/platform.ts:22` installs BankChestEscrow, which delegates to RegisteredStorage (`src/runtime/bank_storage.ts:164`). Reservations bind keys to native slots and enforce fingerprints (`src/core/registered_storage.ts:67–114`). A purchased lot's partial delivery can leave the buyer's recovery item in its original escrow slot (`src/core/engine.ts:1702`).

A scan for matching item types could therefore select another active lot or the buyer's recovery item. Raw container moves bypass the existing journal and can leave phantom stock or duplicate claims. Existing protection also needs a defined owner-facing way to insert and reclaim buffer stock.

Define explicit BUFFER/LISTING/RECOVERY ownership, capacity allocation inside the existing three pairs, owner opt-in, supported-item validation and safe reclaim on abandonment/foreclosure. Only BUFFER stock may be restocked. Keep transfers within the storage abstraction, with intents, verified physical effects, recovery rules and unloaded-container behavior. Extend `core/registered_storage.ts`, `core/ports.ts`, `runtime/bank_storage.ts` and relevant protection/UI; changing `runtime/bank.ts` alone is insufficient. Sharing the existing chests is possible with a new journaled model; additional chests are not inherently necessary.

Acceptance: exclude all active/recovery/reserved/uncertain slots; test restart at each move phase, full or unloaded storage, ownership changes, bad fingerprints and refused overwrite.

### 4. P1 — The restock trigger and resale price do not match the lot model

Spec lines 107–110 say a lot sells down to zero and pulls any matching stack. Current buyLot sells the entire bundle at one price, marks it SOLD and leaves count unchanged (`src/core/engine.ts:1754–1777`). Thus count never reaches zero. Reusing a 16-item listing for an arbitrary 64-item buffer stack at the old price changes the product being sold. A successful API result may also indicate quarantined delivery rather than a clean sale (`src/core/engine.ts:1740`).

Define a persistent owner-authorized listing template with bundle size, full item identity, price and enabled state. After the sale commits, schedule a separate restock transaction that creates a new lot/revision and reservation; specify whether quarantined purchases pause the template. A restock failure must not undo an already delivered purchase. Match enchantments, durability, name/lore, dynamic properties and other supported identity fields, not just typeId. Define insufficient bundle stock, reprice/delist races and restoration of listing limits.

Acceptance: exact bundle quantities, competing buyers, repricing, disabling restock, partial delivery, interrupted sale/restock and no reuse of stale confirmations.

### 5. P1 — Two locks do not specify a safe transfer transaction

Spec lines 64–68 list amount/self/lock guards but omit the established mutation contract. `src/core/engine.ts:116` handles frozen/fenced accounts; `:349` persists intent; `:553` shows the two-phase persistence pattern for a ledger-only operation. `src/core/storage.ts:468` caps combined available and pending wealth. The runtime resolves players to persistent generated account UUIDs (`src/runtime/platform.ts:42–68`).

Specify sender available-funds validation, recipient combined-wealth cap, both-account readiness, revisions, audit operation, durable atomic generation and failure/restart semantics. Credit recipient available coins explicitly, or define another policy. Commands and card must call the same engine method, resolving exactly one recipient account; handle spaces, ambiguous selectors, disconnects and online-only versus offline targets. Revalidate after every form await and notify only after commit. Protect the immediate action-bar notice from the existing 40-tick wealth HUD refresh.

Register `economy:pay`, Any permission and cheatsRequired:false, defer mutating callbacks using system.run, and test the unnamespaced `/pay` alias and collisions on the pinned runtime. Microsoft documents namespaced registration and the before-context restriction in its [custom commands guide](https://learn.microsoft.com/en-us/minecraft/creator/documents/scripting/custom-commands?view=minecraft-bedrock-stable).

### 6. P2 — Withdrawal units and balance displays are underspecified

Spec lines 26–38 describe diamond quantity, but `withdraw(accountId, coinAmount)` currently receives a coin budget and preserves its remainder (`src/core/engine.ts:686–706`). Teller passes coins, not diamonds (`src/gameplay/teller_ui.ts:322,356`). Updating one side can silently dispense or debit the wrong quantity. `WithdrawReceipt` also lacks base/fee fields. Card currently labels coins/10 as withdrawable value (`src/gameplay/card_ui.ts:42,59`).

Choose an explicit API contract (for example withdrawDiamonds(accountId, diamondCount)) and update every caller/test. Preserve the existing quantity-input then confirmation flow, showing the final fee before committing; recheck funds, reserve, capacity and access. Update actual withdrawable displays to floor(availableCoins/11), while labeling any retained coins/10 figure as backing value. Test balances 10/11/21/22, multi-diamond requests and ambiguous dispensing.

### 7. P2 — Five receipt entries cannot track unread offline sales

Spec lines 91–104 have neither a stable sale ID nor an acknowledgement cursor. The same history would be announced every login/card/teller open, and six or more offline sales would silently lose earlier notifications. Timestamps alone can collide. buyLot can return ok with quarantined delivery, so 'completed sale' also needs a precise meaning.

Persist sale operation ID/sequence, status, bounded history, last-acknowledged sequence and unread aggregate counts/totals for entries pruned from the five-entry view. Define commit/notification ordering and acceptable redisplay after a crash. Separate browsing history from automatic unread notices, and distinguish online sales from 'while away'. Capture buyer name at sale time without making name the identity.

Acceptance: repeated opens/relog, same-timestamp sales, >5 offline sales, save failure/restart, quarantine and gross-tax-net reconciliation.

### 8. P2 — Tax rounding permits complete avoidance through small listings

Spec line 48 deliberately floors per-sale tax: prices 1–19 burn zero. One 100-coin sale burns five; ten 10-coin sales burn zero. This conflicts with the high-volume sink goal unless explicitly accepted. Choose documented floor behavior, minimum/ceiling tax, or a persisted fractional remainder accumulator; each has different fairness effects. Use integer arithmetic such as floor(price/20) for the specified floor rule. Tests must cover 1, 19, 20, 21, 99, 100 and split sales rather than asserting an exact 95%/5% split for every integer price (spec line 154).

## Other decisions to make explicit

- Directory: define pagination, categories, case-insensitive matching of type IDs, display names and enchantment summaries (the example 'mending' requires more than base item name), stale/sold/draining results and zero results. Bound previews to serializable metadata and provide physical stall location without remote purchasing.
- Geography: 'accessible anywhere' (spec line 84) conflicts with the current cardAllowed restriction to the commissioned 2048-by-2048 Overworld area (`src/runtime/bank.ts:321`). Decide whether to retain or expand it. Adding a transfer feature intentionally changes the old read-only card policy; update its copy and tests instead of treating the old comment as a prohibition. Apply the same chosen geography/maintenance rules to card, slash command and chat alias.
- Rankings: retaining gross lifetimeSalesCoins is sensible sales analytics, but current wealth rankings use available plus pending wealth (`src/core/ledger.ts:110`), not lifetime sales. Correct spec line 51's rationale; do not silently change ranking semantics.

## Suggested revision and acceptance order

1. Specify burn accounting, schema migration, API units and safety policies; implement and fault-test these before fees.
2. Add fees/tax and durable transfers, then update teller/card/HUD/command displays and gates.
3. Add read-only directory and persisted receipt history/notification acknowledgement.
4. Treat restock as a separate storage/state-machine milestone with owner UI, protection and independent acceptance.

When implementation is separately approved, include core, runtime, bank, gameplay, storage/migration and packaging checks (`npm test`, typecheck, build, validate:pack, package, verify:dist), plus the targeted fault/restart checks above. Qualify commands, forms, double-chest ownership and restock behavior on a disposable pinned BDS with actual mobile clients. Mock tests alone cannot qualify physical chest behavior. Deployment to the existing server remains a separate action.

## Verification and independent review

Codex executed `node reviews/five-feature-plan-2026-10-25/probe.mjs`: PASS, four diagnostic scenarios. It bundles current TypeScript only in memory, uses mock persistence/inventory, and simulates the proposed post-burn states. Confirmed both invariant/restart failures, dropped receipt/burn fields and new-operation rejection. This is evidence of integration gaps, not a test of implemented features. Full suites were not rerun for this documentation review.

Gemini task ec599cd28959 completed SUCCEEDED, Gemini 3.8 Flash High / effort High, process exit 0, denied_actions=[], changed_files=[], checks=[]. It had bounded read-only access and no command grants; it ran no tests. Full receipt in WORKER_RESULT.json. One earlier submission returned a generic tool error; queue inventory confirmed no task was created before this single successful dispatch.

Codex independently validated the findings and corrected unreliable worker line numbers. Rejected its unsupported extra surplus term, the assertion that buffer/escrow can never share containers, its XUID identification (actual accounts are generated UUIDs), and its recommendation to use only a timestamp acknowledgement. Its characterization of every unjournaled item as immediately causing capacity failure was too broad: reserve skips occupied slots and fails only when no suitable free slot remains. Accepted the underlying storage-ownership risk. A read-only card was the prior design, not a reason to prohibit the newly requested feature.
