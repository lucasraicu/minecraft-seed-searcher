# Teller activation, automatic assignment and actionable errors

Latest approved storage/acceptance override: [PLAYER_STORAGE_COLUMNS_AND_FINAL_OPTIMIZATION.md](PLAYER_STORAGE_COLUMNS_AND_FINAL_OPTIMIZATION.md). Twenty user-arranged four-double-chest columns replace independent pool allocation; reserve one whole column on first service enablement. Add final measured optimization and regression stage.

## Approved flow — 2026-10-25

The user approved free teller activation, carrying the card anywhere in inventory without holding it, one teller update for existing players, no additional Xbox-ID binding, and automatic assignment only when the corresponding service is enabled. They additionally requested clear messages explaining missing prerequisites. This supersedes the earlier manual per-player chest assignment requirement and exclusion of automatic pool assignment, but not manual placement/registration of fixtures by an operator. Product requirements are approved; source implementation remains behind the existing persistence qualification/architecture gates.

1. **Activate bank card (free):** Any of the five tellers offers activation/update with a short explanation and confirmation. No diamond deposit or stall purchase required. Bind activation version to the existing authoritative account and ensure the permanent card is issued/protected through the existing portable-item mechanism. Full player inventory leaves issuance pending with a clear retry; never drop/overwrite an item or report access ready while the required card is unavailable. No upstairs space is reserved by activation alone.
2. **Open stall (10 available coins):** At a teller, show the available registered stall and its linked three double chests, price and initial five-listing capacity, then confirm. Automatically assign the available stall and all three exclusive market chests as one unit. Commit ownership, tier, debit and lottery-pot allocation together. Lack of an eligible unit never charges. Upgrades remain 5->10 for 10 coins and 10->20 for 20 coins, at tellers; no storage expansion.
3. **Enable Special Requests (free):** At a teller, confirm assignment of one eligible registered job double chest, separate from all market storage. Save the assignment and enabled state together and unlock the player's first open request. Optional one-time upgrade to five open requests costs 10 available coins. Enabling does not post a request or fund its reward.
4. **Use services:** Require current teller activation and the bank card somewhere in the player's inventory before stall/board access. Do not require it in the selected slot. Buyers need not own a stall; players browsing/fulfilling requests need not enable their own posting/storage service. Posting one's own requests requires Special Requests enabled, an assigned valid job chest and the full available reward. Card menus, wall directory routes and stale open forms cannot bypass these same server-side action prerequisites. Public wealth display and normal walking are not newly gated by this amendment.

Existing players visit once to update their card, preserving any balances, items, ownership, requests and escrow encountered, subject to the latest launch rule: everyone starts with the new paid progression and no free grandfathered upgrades. Preserve already valid assignments rather than allocating new chests. Updating the card never charges a second opening/upgrade fee or clears protected stock. Existing funded request delivery, expiry/refund, offline settlement, recovery and item custody continue independently of whether a player has visited the teller; interactive collection requires the normal verified account/card access and must explain prerequisites.

## Identity and card lifecycle

Persist a distinct pending-card-delivery state when activation is saved but issuance cannot complete. Until the current activation and required card possession are both verified, service access stays blocked. Say “Your bank card is waiting to be issued. Free one inventory slot and choose Receive Bank Card at a teller,” rather than claiming a never-delivered card was lost. Reconcile the actual protected card before any issuance retry; the pending state does not authorize duplicate items. Existing owners updating at tellers see their saved services and Upgrade options after activation, not a second paid Open Stall action.

Use the existing saved bank account binding and verify it on every operation. Card text, item possession, gamertag, client-provided account IDs and a purported Xbox ID never authorize another account. No new Xbox/XUID binding is requested. Copying, giving or replacing the card never transfers money, stall/storage ownership or upgrades. A replacement is free through a teller using the same account and existing issuance protections; it neither resets nor recreates the account. Tellers remain accessible for activation, replacement and prerequisite repair without requiring an already activated/present card. Preserve offhand protection and the existing full-inventory retry behavior. Native card-presence checks must cover the actual supported inventory/offhand locations consistently with portable-item protection.

## Allocation and recovery contract — owners A/B

Operators still place and register stalls, their three market double chests, and separate job double chests upstairs. Automatic assignment uses only that verified registry, never a scan for arbitrary nearby chests, never newly spawned containers. Retain certified pool limits, fixed geometry, separation and existing admin protection. An eligible unit is commissioned, unassigned, correctly paired/linked, accessible to the runtime, and clear of stock, pending allocations, reservations, recovery evidence and prior-owner references. An unavailable/unloaded unit is not silently treated as empty. Never remove existing contents to make a unit eligible.

Use account and pool/unit locks in canonical order plus normal unified publication protection. Revalidate account activation, current entitlement/assignment, candidate registry revision, safe native state and available coins after form confirmation. Persist an idempotent account-bound allocation intent and exclusive reservation so two players cannot obtain the same unit, and one player cannot reserve multiple units through duplicate/different tokens. First opening and free request enablement each have a durable operation type/result. Commit account/service/fixture ownership plus applicable money changes within the same authoritative transaction. Maintain an exact reverse ownership index and reconcile it against the pinned authoritative records; corruption blocks assignment, not somebody else's existing ownership.

The only allocation side effects are protected registry/account ownership and service activation; do not rely on unjournaled nameplates or cosmetic updates as ownership proof. A restart preserves committed assignment and charges once. An ambiguous publish fences its account/unit until evidence resolves it; do not refund/reassign speculatively. Pending/HELD allocations are excluded from the free pool. Abandonment, eviction or failure never makes nonempty or referenced storage free; retain the existing safe turnover policy, no inactivity eviction, persistent paid tiers and no automatic refunds. No client success message until the authoritative result is established.

Browsing/confirmation forms do not hold pool locks or reserve fixtures. Lock and reserve only during the submitted authoritative operation. If the displayed candidate is no longer available, refuse with a stale-assignment message and refresh the preview before any charge; do not silently assign a different location from the one confirmed. Journal debit, pot allocation and ownership under one transaction identity; an ambiguous publication also fences dependent pot publication/settlement, not merely the initiating player's next purchase.

## Error text and next actions — owner D

Use specific codes from typed gateways, translated into short native form/private-chat messages. Include a focusable action where a relevant teller menu can safely be opened, otherwise explain where to go. Errors never perform a hidden purchase, enablement or inventory transfer.

| Condition | Player message |
|---|---|
| Not activated / old activation version | “Activate your bank card at any teller before using stalls or Special Requests. Activation is free.” |
| Activated but required card absent | “Your bank card must be in your inventory. Visit a teller for a free replacement.” |
| Player inventory cannot accept card | “Your inventory is full. Free one slot, then return to a teller to receive your bank card.” |
| Posting service not enabled | “Special Requests is not enabled for your account. Visit a teller and choose Enable Special Requests. It is free.” |
| No stall owned for seller action | “You do not own a stall. Visit a teller and choose Open Stall: 10 coins for 5 listings.” |
| No free market unit | “No stalls with registered storage are available. No coins were charged. Ask an operator to register an available stall and its storage.” |
| No free job chest | “No Special Requests storage is available. Your account has not been enabled. Ask an operator to register an available job-storage chest.” |
| Assigned storage unavailable/invalid | “Your assigned storage could not be verified. Nothing was moved or charged. Try again; if this continues, ask an operator to check your storage.” |
| Insufficient available balance | “You need {cost} available coins; you have {available}. Collect pending earnings or deposit diamonds at a teller.” |
| Listing tier reached | “Your stall has {used}/{limit} active listings. Upgrade to {nextLimit} for {price} coins at a teller, or remove a listing.” At tier20/config ceiling, omit the unavailable upgrade. |
| Request tier reached | “You have {used}/{limit} open requests. Upgrade to 5 for 10 coins at a teller, or wait for a request to finish.” At tier5, omit the upgrade. |
| Bank-wide request limit | “The bank's open-request limit has been reached. Try again after another request closes.” |
| Market storage full | “Your stall storage is full. Sell or retrieve some stock to make room.” Keep compatible stack-room behavior and distinct no-empty-slot warning from STORAGE_FULL_FEEDBACK.md. |
| Job storage lacks delivery capacity | “This player's Special Requests storage has insufficient space for the full delivery. Nothing was taken. They must collect stored deliveries first.” |
| Wrong owner's management/stock action | “This stall or storage belongs to another player. You can buy their listings, but cannot manage their stock.” |
| Busy/stale submission | “Your account or this assignment changed. Nothing new was charged. Reopen the teller menu to check its current status.” Only use this no-charge wording when proven; for ambiguous results use the next row. |
| Result under recovery | “Your previous request is still being checked. Do not purchase again. A teller will show the result when verification finishes.” |
| Bank maintenance | “Bank transactions are temporarily paused for maintenance. Try again later.” |

Unavailable registries, uncommissioned bank and protection failures need their own truthful reason, not “storage full” or “insufficient coins.” Show the first applicable prerequisite without suppressing independent recovery. No public chat spam, internal stack traces, raw account IDs or promises of automatic refunds. Known result receipts take precedence over replayed stale errors. A failed user action never says “nothing moved/charged” if its durable outcome is unknown.

## Acceptance additions

Test free activation without diamonds; legacy one-time update; portable-card issue/replacement with full inventory and offhand; another player's copied card; all directory/card/stall/job routes; protected seller actions versus public buying; enabled posting versus free fulfillment; stale forms after activation/assignment changes; zero available market/job units; unloaded/nonempty/recovery-held candidates; two-player allocation races; repeated same and different tokens; fee+assignment atomicity and lottery-pot overflow; restart at every intent/publication boundary; legacy assignment preservation; no retroactive fees; accurate no-charge versus uncertain-result messages. Re-run existing custody, portable-item, tier, request, protection and migration tests, then disposable-world/native form and available phone/iPad checks. No live deployment is authorized by this document.

## Independent review

Gemini High read-only review b105f57b603f succeeded/process0/denied[]/no edits. Codex accepted explicit pending-card delivery feedback, no browsing-time reservations, legacy teller-menu gating and shared financial fencing. For a stale fixture preview, require refresh/reconfirmation rather than the reviewer's optional silent alternative assignment. Arithmetic and required-flow/link guards were checked independently; no gameplay/native/client implementation or qualification is claimed.

## Latest launch clarification

The user confirmed no real player accounts/items yet: apply the new progression to everyone, not grandfathered20/5tiers. Keep migration safety for any unexpected/test state; no wipe or destruction authorized. Operators decide eventual closure; the four-week duration is an estimate, not an automatic shutdown/expiry of accounts, tickets, claims or deliveries.
