# Handoff to a new Claude Code chat: device session, then the follow-up build

Written December 2 by the previous Claude Code session. Target: Bedrock Dedicated Server **1.26.60.6**. Nothing is running and nothing is deployed, committed or pushed.

**Read first:** this file, then the end of `CODEX_POST_PART1_HANDOFF.md` (owner decisions and Codex review dispositions). Read `CODEX_HANDOFF.md` only if you need older history. Verify facts against the ledger and the files before acting.

## Working rules (owner instructions)

- **One stage at a time.** Load only the mockups and source files listed for the current stage. Never open the whole mockup set at once. View PNGs one or two at a time, and only when a stage needs them.
- **The build is on hold** until the owner says go. The owner has reviewed and approved every mockup listed below, but start each stage only when told, and report after each stage.
- **Subagents:** the owner prefers Claude Code subagents (Opus, medium effort) for implementation and design, with you (the orchestrator) verifying every result on a fresh APFS copy before integrating it. Give each agent an isolated clone (`cp -cR`), a read-only ledger copy (`unlink` the symlink, copy the file, `chmod 444`), owned files and allowed commands. No agent runs Docker or edits the ledger.
- **Deleting files:** use literal paths with `unlink`/`mv`. The `rm` safety check blocks deletes built from variables.
- **Usage limit:** agents hit the 5-hour usage limit once. If one stops, resume it with SendMessage after the reset rather than starting a new one.

## Where things are

| What | Path |
|---|---|
| **Current test build (frozen; do not change shipped files)** | `~/minecraft-native/1.26.60.6/claude-post-device-149/server-framework/1.26.60.6` |
| **Follow-up build patch (latest, v3)** | `~/minecraft-native/1.26.60.6/claude-post-device-149/followup-agent-E.patch` (the agent's workspace is `~/minecraft-native/1.26.60.6/claude-agent-E`) |
| **Approved mockups** (sorted by name, `final_*`) | `~/minecraft-native/1.26.60.6/claude-agent-F/1.26.60.6/source/reviews/client-polish-2026-11-30/mockups/phone/<name>.png`, with screen definitions in `screens.js` next to it |
| Original approved mockups (teller, transfer, etc.) | repository `server-framework/1.26.60.6/source/reviews/client-polish-2026-11-30/mockups/` |
| Mockup review page (owner) | https://claude.ai/artifact/9UwcaE3vcwgFY9LbqGtDNa |
| Shared approval ledger (the only one) | repository `server-framework/1.26.60.6/source/reviews/client-polish-2026-11-30/native/NATIVE_APPROVAL.operator-local.json` |
| Device checklist (identical in repository and candidate) | `.../client-polish-2026-11-30/CLIENT_CHECKLIST.md` |
| Stock-menu fallback resource pack | `~/minecraft-native/1.26.60.6/claude-post-device-149/fallback-stock-ui/` (README inside) |

**Ledger after the last run:** 194 attempts, release slots through 199, three reserves through 202. Owner authorization: "I approve as many release slots and compute u need". Record each new allocation, with its reason, under the harness lock.

## Order of work

1. **Device session on the current build** (when the owner and testers are ready). Steps are in `CODEX_POST_PART1_HANDOFF.md` → "Next executable steps (phone session)" and in the checklist's "Post-Part-1 build" section, which comes first. Testers: the owner, ExultantSiren92 (allowlist `~/minecraft-native/1.26.60.6/device-town-18pack-i6giah65/allowlist.json`) and a second, ordinary non-operator. Re-check the LAN IP (`ipconfig getifaddr en0`). The cache harness is `native/cache-client/run.py capture --execute --seed-bank-backup <bank 175 backup> --phone-lan <IP> --tester ExultantSiren92 --tester-allowlist <allowlist>`. Then the market capture and restore, regenerate the gates, rebuild and repackage, re-prepare the stack (move the old `release-stack/` aside first), and run the final `release_native.py capture`/`restore`.
2. **Follow-up build, in the stages below**, only after the owner says go. Apply the v3 patch to a fresh copy of the current build. Build stage by stage, and verify each stage with all suites on a fresh copy.
3. **Merge** the follow-up only after the current build passes device testing. Then rebuild the compatibility archives, bump `world_resource_packs.json` to Economy RP [1,3,3], requalify everything (follow `town-requalify-170.py`'s guarded-rebuild pattern), run the changed-tile map test again (archive identity uses `isStackableWith`), and do a short device pass on the new screens.
4. Reconcile into the user's working tree, preserving their edits, and ask for a deployment decision.

## Follow-up build stages

For each stage, load **only** the listed mockups (PNG names under the approved mockups folder) and source files.

**Already in v3, done:** cross-pack scoreboard switch; grave grid; Land Claim screens; profile layout; request-confirm conditions; map archive identity; customer preview mark; map observation prompt; Economy RP 1.3.3; TPS wording; lottery confirm (`final_lottery_confirm`); Crown Auction hero (`final_auction`, `final_auction_confirm`, `final_auction_peek`, `final_auction_bid`, `final_auction_peekunlock`); Colosseum screens; hosted 60-second lobby; 5-minute match clock display; `hero` layout. The lottery cards main screen is built but behind `LOTTERY_GRID_APPROVED=false`, which is now approved; flip it in stage 1.

**Stage 1. Lottery and the shared chooser.**
- Mockups: `final_crown_lottery_hub` (new `split` two-panel layout), `final_lottery`, `final_lottery_results`, `final_lottery_mega`, `final_lottery_mega_confirm`, `final_lottery_entries`.
- Code: `gameplay/gazebo_service.ts`, `lottery_ui.ts`, `financial_gameplay.ts`, `combat_ui.ts` (Mega).
- Work: the chooser replaces today's mixed "Lottery & Auctions" list. Auction winnings move to the auction side. Enable the cards. Mega as cards (a proposal the owner approved).

**Stage 2. Crown Auction remaining screens.**
- Mockups: `final_auction_bidders`, `final_auction_bid_history`, `final_auction_winnings`, `final_auction_winning_item`, `final_auction_collect_confirm`, `final_auction_calendar`.
- Code: `crown_auction_ui.ts`.

**Stage 3. Bank remaining screens.**
- Mockups: `final_bank_deposit`, `_deposit_confirm`, `_withdraw`, `_withdraw_confirm`, `_transfer_recipient`, `_transfer_amount`, `_earnings_confirm`, `_card`, `_services`, `_recoveries`, `_recovery_confirm`, `_template_confirm`.
- Code: `teller_ui.ts`, `transfers_ui.ts`, `player_services_ui.ts`, `template_shop_ui.ts`.
- Recovery reasons: show plain wording, never the code or any storage column. Mapping:
  - `BUY_PARTIAL_DELIVERY_REMAINDER` → "Part of a purchase didn't fit in your inventory"
  - `DELIST_PARTIAL_DELIVERY_REMAINDER` → "Part of a removed listing didn't fit"
  - `STALL_ABANDONED` and `STALL_FORECLOSED:*` → "Your stall closed, so its stock was returned"
  - `PACK_LISTING_INCOMPLETE_REAL_STOCK` → "A pack listing was missing stock, so its items were returned"
  - every `*_AMBIGUITY` code (BUY/DELIST delivery and partial, `CLAIM_DELIVERY`, `WITHDRAW_DISPENSE`) → "A delivery couldn't be confirmed, so it's held safely for you"

**Stage 4. Collecting winnings (new gameplay; careful).**
- Mockups: `final_bank_collect`, `final_bank_collect_confirm`.
- Code: `ready_to_collect.ts` and each source's claim path.
- Owner decision: collect at **both** the teller ("Collect all" plus per-row collect) and each feature's own spot. Lottery and Colosseum coins stay automatic. "Collect all" must respect inventory space, never lose or duplicate anything, and leave whatever doesn't fit waiting. Write crash and idempotency tests.

**Stage 5. Colosseum additions.**
- Mockups: `final_colosseum` (Elo panel and leaderboard row), `final_colosseum_ranked`, `final_colosseum_join_ranked` (new ranked confirm with a ±Elo row), `final_colosseum_lobby` (host Elo), `final_colosseum_stakes`, `final_colosseum_custom`, `final_colosseum_leave` (confirm proposal), `final_colosseum_results` (needs new per-match history records), `final_colosseum_leaderboard`, `final_colosseum_leaderboard_player`, `final_colosseum_busy`, `final_colosseum_hud`.
- Code: `combat_ui.ts`, `arena_modes_ui.ts`, `slayer_standings.ts` (existing `!glory` leaderboard), `colosseum_engine.ts`.
- Per-player fee display: 10% of the pot split per player (0.5 / 1 / 2.5 at 5 / 10 / 25). Display only.
- Timeout stays a draw with full refunds.
- Leaderboard: drop players with 0 matches, add draws, show the viewer's rank, give the viewer's own row the gold style, open a public Glory card on tap (never the wealth profile), and add the attendant button.

**Stage 6. Bounties.**
- Mockups: `final_bounty_board`, `_targets`, `_hunt`, `_post`, `_confirm`, `_contributions`, `_cancel_confirm`, `_trophies` (friendly status labels, not raw codes), `_hall`.
- Code: `financial_gameplay.ts` (Bounties), `bounty_presentation.ts`.

**Stage 7. Rules screens in one style.**
- Mockups: `final_bank_rules`, `final_auction_rules`, `final_lottery_rules`, `final_lottery_mega_rules`, `final_colosseum_stakes`, `final_bounty_rules`.
- Pull every number from the code constants, not the mockup text.

After every stage: typecheck, validate:pack, core, runtime, bank, gameplay, packaging `run_tests`, and compatibility `node check.mjs`, all on a fresh copy. Regenerate the patch, report counts to the owner, and wait for go before the next stage.

## Known limits to remember

- Mockups are design targets, not 1:1. The game uses the Minecraft font, the player's GUI scale and native controls (sliders, dropdowns, text boxes). Compare with device screenshots.
- Every Economy source change re-stales all native evidence. Results bind about 400 files. Never change the current build's shipped files.
- The custom-UI router in the Economy RP is always loaded. The off switch is `/economy:admin` → Use stock menus. The emergency option is the fallback pack.

## Also still open from the freeze (do not lose these)

**Phone session (blocks release):**
- Real Hunting Cache placement, then the market capture and restore (opens catalog, cache and staffReserve; these gates are still closed).
- Final 18-pack capture and restore.
- Two-player checklist, including: surveyor visibility and night-skip, claim notices, custom menus on Pocket and Classic, the provisional 28-character label limit, and the JPEG-in-PNG textures.

**Small known gaps; fold into the follow-up build, not the frozen test build:**
- Teams confirm and text screens treat "busy" as cancel (only the main menu retries).
- The glued-number text test is narrower than the spec.
- Spectator surveyor mode is untested.
- G1 (legacy name-matched houses) is kept by owner decision.

**Documents:**
- Finish agent B's stale-doc list (`RECONCILIATION_2026-12-02.md` §3): `PLAN.md` C5/C6 statuses, `MENU_COVERAGE.md` counts, and checklist known issues that are already fixed.
- `ui-spike/prepare.py` is stale against `town_ui`: refresh or retire it.

**At deployment:**
- An operator runs the first full map survey on the real world at a quiet time. All wall evidence so far comes from the flat test world.
- Get the final host's OS and CPU to judge the 18/15 TPS defaults (operator-tunable).
- Fix the stale Economy RP version in `SELECTED_PACKS.json`.
- Reconcile into the user's working tree.
- Ask the owner for a deployment decision.

## Teams (added December 2, late)

- The original approved `team.png` (Team management, built in the current build behind the switch) and `teamprofile.png` are on the review page.
- Design agent F is drawing every other reachable Teams screen as `final_team_*` in the same approved-mockups folder.
- When the owner approves them, add a follow-up build **Stage 8: Teams**. Load only the `final_team_*` mockups and `gameplay/teams_ui.ts` plus what it opens.

## If Codex takes this over instead of Claude

- **Workers:** follow `AGENTS.md`. Use Antigravity Gemini workers (High reasoning) or direct Codex work in place of "Claude Code subagents". Keep the same isolation: cloned candidate, read-only ledger copy, owned paths, no Docker for workers, and independent verification by the orchestrator on a fresh copy.
- **Mockups:** use the local PNGs listed per stage (approved-mockups folder `final_*`, plus `team.png`/`teamprofile.png` in the repository mockups folder). Load only the current stage's screens. The claude.ai review page cannot be updated from Codex. For any new mockups, render them with `render.mjs` in a scratch copy of the tree (it fails inside the mockups folder on three missing add-on icons) and give the owner the PNG paths.
- Everything else (device session, ledger rules, requalification, merge order, open items) applies unchanged.

## Owner device test server (running, December 2–3)

- **Container:** `device-current-test`, image `sha256:df504f23…`.
- **Server folder:** `~/minecraft-native/1.26.60.6/device-town-current-170`, a copy of the flat Central Town device world with the current build's exact 18-pack release stack installed. The November 30 packs are in `old-packs-nov30/`.
- **Permissions:** Economy's script module gets the GameTest permission in `config/0b5d4c36-…/permissions.json`.
- **Address:** Tailscale `192.0.2.1:19142` (TCP and UDP).
- **Allowlist:** ExultantSiren92. Default player permission is operator, as in the earlier device town.
- **Boot:** clean (healthy, commissioned, no errors).
- **Mac sleep:** `caffeinate -ims` (pid in `caffeinate.pid` there) keeps the Mac awake. Stop it with `kill $(cat …/caffeinate.pid)` after testing.
- **Stop the server:** `docker stop device-current-test`.
- **Not touched:** the original device town (`device-town-18pack-i6giah65`, container `device-18pack-test`).
- **Real-terrain town:** the owner chose to build it later as a separate task.

## Device finding (December 3): tellers hard to tap

- **Cause:** on phones, taps on a teller usually land on the white glass pane above the counter (counter y = origin+1, open gap y+2, glass y+3 in front of each teller). `gameplay/index.ts` handles only taps on the teller entity, so a tap on the window does nothing. Confirmed with a temporary diagnostic pack on the owner device server: `beforeBlock minecraft:white_stained_glass_pane` and no entity interaction.
- **Follow-up fix (first stage, before UI stages):** in the `playerInteractWithBlock` handler, treat a tap on the teller window or counter block directly in front of a registered teller (within its 1-block column, player within the teller reach) as a teller tap: cancel the event and call `openTellerMenu`. Add a test.
- **Cleanup:** remove the temporary `behavior_packs/zz_diag_interact` pack and its `world_behavior_packs.json` entry from `device-town-current-170` after testing.
- **Test server state:** the Economy RP there is currently the stock-UI fallback (1.3.3). The custom-UI RP is in `rp-with-custom-ui/`.

## Device finding (December 3): custom menus render broken. This changes the follow-up order.

Screenshot: `server-framework/1.26.60.6/source/reviews/client-polish-2026-11-30/device-round-2/custom_confirm_transfer_broken.png` (owner device, custom menus ON, current build, custom-UI RP as 1.3.4).

- **Safety defect:** on the custom confirm (transfer), BOTH footer buttons read "Cancel". The left one (slot 4) is the confirm action, so pressing a button labelled "Cancel" would send coins. Data binding (recipient, amount, fee, balance after) is correct.
- **Layout defects:** green panel backgrounds are offset from their text, there are large black areas where the frame should be, and the buttons are tiny with labels overflowing.
- **Owner expectation:** with the switch on, every helper-built menu is routed to the general template (by design), so "everything" looks custom.
- **Instruction to the owner:** keep custom menus OFF (`/economy:admin` → Use stock menus) for this build's testing.
- **Follow-up order change:** before any UI stage, add **Stage 0, fix the custom renderer on device**. Iterate on the teller and transfer confirm with owner screenshots (phone and iPad, Pocket and Classic) until they match the mockups. Fix the confirm button labels first (safety). Consider limiting the routing to screens that have an approved design. Only then build stages 1–8.

## OWNER DECISION (December 3): build every screen the basic Bedrock way. This supersedes the custom-layout plan.

**Rule:** all follow-up screens use **stock Bedrock forms** (ActionFormData, ModalFormData, MessageFormData). No custom JSON UI layouts.

The mockups are the guide for **content, order and wording only**, not visual layout.

**Style for every screen:**
- **Limited text, but as much as needed.** One short body section at most. Put key numbers first (balance, cost, fee, balance after, time left, Elo, rank). No paragraphs a player has to scroll through to act.
- **Clear buttons.** Each button is short and says exactly what it does ("Send 44 coins", "Join current match", "Collect all"). Add a second line only for the key fact (price, count, time). Use item icons where the pack has them.
- **Destructive or confirming actions** say exactly what happens and to whom. Cancel and Back are always clear and safe.
- **Consistent structure on every screen:** the title names the area and screen, then the body (a few short lines), then the action buttons, with Back or Close last.
- Rules screens are short sections with headings in coloured text, using real values from the code constants.
- Coloured text (`§` codes) is allowed sparingly, for headings and the one key figure.

**Stage changes:**
- **Stage 0 (new first stage):**
  - Make the shared menu helper always render stock Bedrock forms. Remove or disable the custom-UI routing in the Economy RP (`economy_rp/ui/server_form.json` override and `town_ui.json`) so nothing can route to the broken custom renderer. Keep the generator and templates in the repository, unused.
  - Fix the confirm-label defect at its source: a confirm can never show "Cancel" on the confirming button.
  - Add the teller window-tap fix (from the December 3 finding above).
  - Verify on the owner's devices.
- **Stages 1–8** stay as listed (lottery and chooser, auction, bank, collect all, Colosseum, bounties, rules, teams). Build them with stock forms following the style above. The `split`, `hero`, grid, card and profile layouts become a stock-form equivalent: a list of clear buttons, a body summary and a confirm with key facts.
- **Custom JSON UI** becomes a separate, optional later project. Do it one template at a time, with owner device screenshots each round, only if the owner asks. The screen content built now is reused.
