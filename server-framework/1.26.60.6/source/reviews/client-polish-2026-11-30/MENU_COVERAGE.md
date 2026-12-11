# Shared menu helper coverage (review finding #7)

## Current status (stock Bedrock follow-up)

- **Stock-only mode:** Economy runs in **stock Bedrock mode** (`customUiEnabled() === false` in `economy/src/gameplay/ui/menu.ts`; custom JSON-UI overlays are retired from `economy_rp/ui/`). Shared helpers (`showMenu`, `buildMenu`, `showConfirm`, `buildConfirm`) emit standard Bedrock stock `ActionFormData` and `MessageFormData`. `ModalFormData` remains native by design for input controls ([STYLE.md](STYLE.md)). The coexistence probe in [ui-spike/README.md](ui-spike/README.md) is **historical and retained for the prior custom-UI build only**.
- **Teller shared-helper follow-up:** In `economy/src/gameplay/teller_ui.ts`, `showMessage` now builds its two-choice notice (`Back to Teller` vs `Close`) through `buildConfirm`, while close-only notices remain on single-button `showMenu`. All selected player-facing routes pass `menu_coverage_test.py` (`test_all_selected_player_routes_use_the_shared_action_and_confirm_helpers`) with **zero** player-facing direct `ActionFormData`/`MessageFormData` constructors and no new exception.
- **Current inventory.** The stock source has 126 shared-helper call sites, 61 direct action or message constructors on operator/setup and unselected legacy paths, and 54 native input forms. The exact device stack and physical rendering qualify separately. [Source inventory](menu_coverage.json)

---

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

## December 1 working source

The inventory now finds 113 shared-helper call sites, 58 direct action or message form constructors and 53 native input forms. The 58 comprise 56 operator/setup constructors and two in a standalone legacy Milestones pack. Its behavior UUID is absent from the selected 18-pack stack. The current player-facing paths in the table below have zero direct action or message constructors. These are source counts. Helpers shared by several menus count once. The packaged candidate needs its own inventory after native qualification. [Current source inventory](menu_coverage.json)

The reviewed native exclusion is exactly `economy/src/gameplay/ui/menu_labels.ts`. It contains 15 button labels. Both consumers, the shared menu helper, inventory scheduling, money, item custody, storage and protection code remain in the native input closure. The validator checks literal syntax, expected keys, visible text, allowed imports and use only in label fields at probe build and proof validation. Historical evidence is preserved.

## November 30 baseline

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

## Package and device acceptance

Re-run the same inventory on the next qualified release archive. Check the vendor forms, list scrolling and long names on the phone. The operator screens above remain the reviewed exceptions.
