# Shared menu helper coverage (review finding #7)

**Correction to the A5 report.** A5 was reported done, but its check that every
in-scope menu goes through the shared helper was never run. The style guard in
`menu_test.ts` only checks colours and wording. This inventory is that check.

Source: `python3 -B menu_coverage.py` → [menu_coverage.json](menu_coverage.json), working
tree on 2026-11-30, excluding tests, the committed build bundle and VCMC. Re-run it with
`--candidate <unpacked package>` once a release candidate is packaged; that records the
candidate's hash with the results.

| | Count |
|---|---|
| Menu screens built through the helper | 27 |
| Menu screens still built directly (`ActionFormData` / `MessageFormData`) | 153 |
| Text, number and dropdown forms (`ModalFormData`): native by design | 53 |

**Fully on the helper:** the gravestone recovery menu and the Item Requests board.

**Restyled by the house-style sweep but not on the helper:** they already have plain
titles, readable colours, consistent Back/Close and no touch-only wording, but don't go
through the helper. Part B's custom UI is applied in the helper, so these would keep the
stock look until migrated.

## Still built directly

### Player-facing: migrate before Part B (about 97 screens)

| Area | File | Direct |
|---|---|---|
| Land Claim | `landclaim/scripts/ui-main.js` (+1 in `protection-manager.js`) | 19 |
| Crown Auction | `crown_auction_ui.ts` | 10 |
| Arena, lottery | `combat_ui.ts`, `arena_modes_ui.ts`, `gazebo_service.ts` | 12 |
| Stall sub-screens (claim, reprice, remove, list, rename, abandon, upgrade) | `stall_ui.ts` | 8 |
| Bounty trophies, Hall of Fame, rules | `financial_gameplay.ts` | 7 |
| Pack and quantity offers, stock listing | `market_owner_ui.ts` | 7 |
| Restocking | `restock_ui.ts` | 7 |
| Teller sub-screens (deposit, withdraw, recovery, earnings) | `teller_ui.ts` | 6 |
| Leaderboards, standings | `leaderboard_ui.ts`, `slayer_standings.ts` | 9 |
| Shop catalog (restyled in A3) | `catalog_ui.ts` | 3 |
| Shelf samples, card services, card, transfers, teams, template shop | various | 11 |

### Operator-only: deliberate exceptions for now (about 56 screens)

Admin, recovery and audit tools; bank, civic, arena, map, storefront and staff-reserve
setup; Land Claim admin; Stalkers config. These are rarely seen, mostly long technical
flows, and their tests drive them by position. They have the house-style text fixes.
They can migrate later, or stay native under Part B.

## Recommendation

Migrate the player-facing screens onto the helper as the first step of Part B, before
the custom UI work starts. Each screen gets the same treatment the request board had,
with its tests updated, at roughly the same effort per screen. Keep the operator screens
as listed exceptions.
