# Auction menus and reward preparation delivery

2026-10-26. Direct Codex work, within the user-confirmed auction/UI boundary.
This is a development module handoff, not a live deployment or release approval.

## Implemented files

- `src/gameplay/crown_auction_ui.ts`: public auction overview, whole-coin bidding
  and explicit confirmation; paginated24-lot catalog; private reward-status
  browsing; teller-only claim menu and confirmation. All controls are native
  focusable forms. No chat commands, hover actions or special gestures required.
- `src/core/crown_rewards.ts`: verifies detached reward contents against the
  approved catalog, including exact enchantments, full durability, potion effect
  and physical bundle contents. Never substitutes loose contents for a bundle.
- `src/runtime/crown_items.ts`: actual pinned-SDK ItemStack, EnchantmentTypes and
  Potions adapter. Builds detached stacks only. Standard splash weakness is
  verified against the SDK's standard effect ID/duration. Bundle contents must
  survive cloning and native inventory readback; unsupported components fail.
- `tests/gameplay/crown_auction_ui_test.ts`, `tests/core/crown_rewards_test.ts`,
  `tests/crown/crown_items_test.ts`, `tests/crown/mock_crown_minecraft.ts`.
- `tools/crown_check.mjs`: isolated reward test runner; optional explicit
  `CROWN_NODE_MODULES` dependency directory, no shared mock/wrapper modifications.
- `tools/bedrock/crown_rewards_probe.ts`: prepared disposable-server entry point
  for all24 actual reward lots. No player/world inventory writes; NOT executed.

## Integration contract — finance chat owns all wiring

Import `openCrownAuctionMenu`, `openCrownClaimsMenu`, and `CrownAuctionMenuPort`.
Supply an adapter; these functions do not import or mutate the shared engine.

- `account(player)` resolves the authenticated account; never trust an item name,
  display name or menu-supplied account identifier as ownership proof.
- `access(player, 'auction' | 'claims')` must check actual interaction position,
  bank readiness and owned card in inventory/offhand. Claims require a teller.
- `snapshot(accountId)` returns only that player's claims, current authoritative
  auction, displayed deadlines, available funds, maximum bid, monotonic next bid
  sequence and revisions. Filter claims by authenticated owner server-side.
- `bid(request)` calls the authoritative bid gateway. Captured sequence/revision
  must be checked under its locks; UI checks are not authorization. On rejection
  return `{ok:false,message:<clear player-facing explanation>}`. Do not retry an
  uncertain commit. Successful responses are receipts from the saved gateway.
- `claim(request)` must persist the delivery intent before native writes, verify
  complete inventory capacity, prepare the whole lot first, deliver only under
  the authenticated claim, and durably finalize or quarantine uncertainty. Claim
  ID/revision and persisted status prevent repeat delivery. No fee is charged.
  A zero-mutation capacity rejection retains the ready claim. An ambiguous native
  write must NOT be represented as safe-to-retry.
- Public menu sessions acquire the shared SessionManager and release in finally.
  If called inside a teller/router session, pass `{callerOwnsSession:true}` and
  retain that caller's existing global session. Do not set this without a held
  session. An additional local lock rejects concurrent auction/claim forms.
- Adapter deadlines must reflect the latest **21:30 hard bidding close and22:00
  Chicago settlement**. UI displays supplied epochs; it does not infer the older
  21:00/soft-close policy or operate a scheduler. Calendar day/config stays owned
  by the shared integration chat.
- Call `prepareMinecraftCrownReward(day)` before committing a delivery intent.
  If preparation cannot verify the native item, retain the saved claim and show
  a specific unavailable/review message. Do not grant a fallback item or issue a
  second claim. Qualification must prevent bidding on unsupported lots.
- A saved claim must bind its approved catalog definition/version. The current
  preparation module reads the shared catalog; it does not migrate old claims.

Snapshot errors, stale revision, identity/range/card changes after forms, canceled
confirmation and invalid values do not call financial mutations. At most one bid
or claim submission occurs per menu visit. Claim statuses DELIVERY_INTENT and
BLOCKED show operator-review guidance and cannot be retried through these menus.

## Independent nonfinancial map correction

`scripts/auto_surveyor.py` and `tests/auto_surveyor_test.py` now distinguish return
command dispatch from verified arrival. A successful stdin write is
DISPATCHED_UNVERIFIED, never RESTORED; `operator_returned` stays false without
position proof. Waypoint commands explicitly target Overworld; return commands
explicitly target the reviewed destination dimension. No survey/live command ran.

## Verification and remaining qualification

- Full gameplay wrapper:346 tests PASS, including12 auction-menu cases. The
  wrapper also passed the production strict TypeScript check.
- Dedicated reward runner:8 cases PASS, exercising all24 lots through the injected
  test adapter and the native adapter with simulated SDK items. These are NOT
  native-server capability receipts.
- Survey regression:49 tests PASS, including dimension targeting and dispatch
  versus arrival truthfulness. No actual map coverage/pregeneration certified.
- Full shared core check was not rerun during this bounded assignment. Its prior
  ownership-transfer checkpoint reported a concurrent bounty timing assertion
  failure; the finance chat owns that reconciliation.
- Native reward probe is prepared, not executed. In particular physical bundle
  inventory support may be unavailable; do not mark these lots qualified until
  actual BDS receipts verify them. Native inventory delivery and crash/restart
  claim proof remain with the finance/integration owner.
- Phone/iPad: verify long catalog readability, keyboard opening, cancel/back,
  quick double taps, walking away, inventory-full claim rejection, reward status
  and a successful exact claim. Controller/keyboard clients remain untested.
- Shared teller/board routing, transaction adapter, native delivery, scheduling,
  packaging/deployment and final integrated profiling remain outside this chat's
  exclusive ownership. No shared finance/schema/fee files were edited in this
  assignment; no commit/push, live deployment or new profiling campaign occurred.

Other uncompleted plan items depend on shared integration or native/client
qualification: paid progression/columns, Special Requests/restock producers,
financial milestones, integrated optimization, map coverage/live tracking and
device qualification. They are not claimed complete by these independent tests.
