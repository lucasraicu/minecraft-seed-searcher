# Paid stall and Special Requests capacity — 2026-10-25

Latest authoritative override: [lottery funding and schedule](LOTTERY_FINAL_FUNDING_AND_SCHEDULE.md): one 100-coin draw at 10 PM America/Chicago; tickets burn, non-ticket fees fill the next-prize pot to100 then burn overflow; offline winners are paid automatically. Conflicting historical rules below are superseded.

## Authority and status

The user instructed: “make it so 5/10 is +10 and then straight to 20 is +20. add this all into the implementation”. This replaces the earlier proposed 15-listing tier and the free immediate 20-listing allocation for NEW stall owners. It retains the immediately preceding Special Requests choice: one free open request, one 10-coin upgrade to five. The preceding recommendation that these NEW unlock fees fund the lottery is carried forward with this instruction to add the combined proposal. Existing sales taxes and withdrawal fees are unchanged.

This is a mandatory implementation addendum to both combined plans. It records authorized product requirements, not completed game code or deployment. The failed persistence qualification and unapproved replacement storage architecture remain separate gates. Do not implement a second temporary financial save path to bypass them.

## Prices and scope

| Purchase | Capacity afterward | Additional coins | Cumulative coins |
|---|---:|---:|---:|
| First stall opening | 5 active listings | 10 | 10 |
| Stall upgrade | 10 active listings | 10 | 20 |
| Final stall upgrade | 20 active listings | 20 | 40 |
| Special Requests starter | 1 open request | 0 | 0 |
| Special Requests upgrade | 5 open requests | 10 | 10 |

There is no 15-listing tier and no per-listing purchase. A 5-to-20 shortcut, if exposed, costs the two remaining upgrades combined (30 coins), never 20 coins; the normal UI offers the next tier. Fully upgrading both systems costs 50 coins, equivalent to five diamonds deposited at the unchanged 10-coin rate. Purchases use available coins only, never pending earnings, held rewards or physical inventory diamonds.

Initial implementation exposes and accepts only consecutive transitions 0->5, 5->10, 10->20; reject direct 5->20 input. The shortcut arithmetic above is explanatory, not a required extra purchase mode. Upgrades require current ownership of an assigned active stall. Reclaim computes its price server-side from the saved tier (tier 0: 10 coins and set tier 5; existing tier: zero and retain tier), with operation identity distinguishing claim from upgrade.

These are one-time, account-owned entitlements, not rent or a charge per sale/request. All stall tiers retain three assigned double chests; request storage remains one separately assigned double chest. Maximum one stall per player and 20 physical stalls remain unchanged. An entitlement alone cannot create a stall or bypass storage qualification. First stall opening automatically allocates an available registered stall and its three valid exclusive storage chests, with claim, assignment and fee committed together. Public browsing, buying, fulfilling requests, and collecting earned rewards remain free of these unlock charges. A poster first enables Special Requests at a teller to receive an available registered job chest, and must fully fund every reward separately. Global open-request limit remains 50; actual certified storage/admission bounds also apply.

## Persistence and monetary contract — owner A

Persist and strictly validate per-account capacity entitlements, e.g. `stallListingTier: 0 | 5 | 10 | 20` and `requestCapacity: 1 | 5`, through types, loaders, migrations, journal operation allowlists, snapshots, recovery, and reconciliation. Tier 0 means no opening entitlement. These fields must not be lost when account records are reconstructed. The first successful opening buys the permanent 5 tier. Existing-tier owners reclaiming an available stall retain capacity and do not repay an opening fee; safe turnover and one-stall ownership checks remain mandatory. Abandonment does not refund or erase a purchased tier. Administrative forced turnover never transfers the former owner's entitlement to another player.

Each fee P moves available coins to lottery pot: delta C=-P, delta Lpot=+P, delta J=delta B=delta R=0. Preserve C+J+L+B=10R, historical burns, and the existing tax split bit. Never burn these fees, credit them to the seller, or mint a grant. Updating a tier/claim without its debit and pot allocation, or charging without granting the tier/claim, is forbidden.

Use typed financial gateways and durable intent/final operation records for stall opening, listing upgrade and request-capacity upgrade. Under account, stall where applicable, and shared lottery publication protection, re-read the current tier/revision, available balance, bank readiness, ownership and assignment. Compute the server-owned price; do not trust a form's quoted debit or target. Persist an account-bound request token and result so duplicate input/reconnect/restart cannot repeat either charge or grant. Unknown publication outcomes fence the affected account/operation for evidence-based recovery; never blindly charge again or claim a refund while publication is ambiguous. Reserve result/recovery capacity before charging. Return a receipt containing old/new capacity, fee and balance. Fees feed the normal lottery funding/countdown eligibility pump without bypassing its separate draw rules.

Check safe-integer amount bounds and lottery aggregate/pot capacity before debit. If configuration disables the target tier, do not sell an unusable upgrade. A temporarily full global request pool does not revoke a purchased entitlement: show that capacity ownership does not guarantee immediate posting or physical assignment. Simultaneous different request tokens for the same next tier must serialize; the loser returns a stale/already-owned result with no charge, even if its token differs.

If lottery publication is locked, refuse retryably before charging; do not create a second fee escrow. Fees accepted between draw transactions increase unallocated pot only, never the reserved current prize or saved winner claim. Draw finalization carries forward the latest pot balance rather than replacing it with an earlier snapshot and losing concurrent funding.

## Enforcement, UI and native storage — owners A/B/D

The authoritative listing ceiling is min(configured maxLotsPerStall, purchased tier). Count ACTIVE listings under locks. Enforce on manual listings, explicit special-item queues and automatic restock successor activation, preserving existing escrow/recovery fences and exact seller bundle/price. A sold lot that is replaced does not consume two active slots. If another listing fills its capacity first, retain the refill stock and show a capacity reason; never overwrite another lot. Template creation or editing cannot bypass activation limits. Repricing/collection/delisting existing stock must remain available.

The authoritative OPEN-request ceiling is min(purchased requestCapacity, hard per-player maximum 5), alongside the global 50 and existing lifecycle/escrow admission rules. Delivery intents and HELD recovery do not create a loophole for concurrent posting; retain the combined plan's reservation rules until fulfillment/refund has been resolved. Upgrade neither releases held rewards nor closes existing requests. Recheck after every form await and inside the posting transaction.

Show current capacity, active/open usage, next upgrade and exact additional price in existing native stall/board menus; require a review/confirm screen. Explain insufficient available coins, unavailable assignment, global/storage limits and stale tier separately. No required chat commands or new tier-card items. Duplicate taps, cancellation, closing forms, disconnect and successful receipts must follow existing cross-input UI rules. Listing capacity and upstairs chest fullness remain distinct messages.

## Launch progression and migration

The user confirmed that there are no real player accounts or stored items yet and everyone should use the new progression. **No grandfathered20-listing or5-request grants.** All production players begin with no stall entitlement and one free request slot after free teller enablement. Card activation alone does not allocate storage. First opening and upgrades use the prices above for everyone.

Still preserve valid development/test or unexpected legacy identities, balances, items, funded jobs, claims and recovery evidence if encountered by migration. Never reset/delete a world or silently wipe its records because launch is pending. An old active listing or funded request beyond the new capacity is not destroyed: block additional admissions while preserving existing collection, settlement and safe removal, and report the exception for operator review. Unknown preexisting entitlements fail closed rather than receiving free upgrades. This safety behavior is not a grandfathering grant. Migrate once with the unified version/layout rules and verified paired backup.

## Approved teller/card and automatic assignment flow

Required override: [TELLER_ACTIVATION_AND_ASSIGNMENT.md](TELLER_ACTIVATION_AND_ASSIGNMENT.md). The user approved free teller activation, card carried without holding, legacy players updating once, and existing saved account identity without Xbox-ID binding. Stalls plus three chests are automatically assigned from the verified registry when opened for 10 coins; a separate job chest is assigned on free teller enablement of Special Requests. Activation alone reserves no upstairs storage. Operators still place/register all pools; prior manual per-player assignment/exclusion statements are superseded narrowly. Clear actionable errors and race/restart-safe assignment are mandatory.

## Independent requirement review

Gemini High read-only review b1dca036a9ed succeeded/process0/denied[]/no edits. Codex accepted explicit legacy-state handling (subsequently superseded by the user's new-progression-for-everyone decision), active-stall upgrade precondition, claim/reclaim price discrimination, strict next-tier transitions and draw/pot concurrency clarification. Disabled-tier purchase rejection was already added independently. No separate escrow or save format was introduced. Prices and accounting arithmetic checked independently; no gameplay implementation claimed.

## Acceptance and integration order

1. A adds entitlements and operation types to the unified approved persistence implementation/migration, validates deltas, and freezes typed interfaces before D consumes them. No independent B/D save format.
2. A tests opening, 5->10, 10->20, invalid 15/downgrades, unaffordable upgrades, unchanged reserve/burn/tax split, pot funding, invalid ownership, exact-once replay and failure at every publication boundary. Verify cumulative stall 40 and combined 50.
3. A/B test authoritative manual/auto-refill concurrency at capacity, safe custody on refusal, per-account 1/5 request limits, global bounds, independent reward holds and continued fulfillment/collection. Preserve all three market chests regardless of tier.
4. Migration/restart tests cover offline legacy owner, legacy nonowner, new account, repeated upgrade startup, reclaim/abandon/ownership change, and unknown records. D tests current-tier previews, stale submissions, duplicate/cancel/disconnect, insufficient funds, receipt feedback and separately full upstairs storage.
5. Include populated entitlement/operation records and fee/pot contention in native persistence qualification; retain existing transaction budgets. Then run integrated disposable-world and available phone/iPad checks before any separately reviewed live deployment. Do not report this feature implemented from documentation alone.
