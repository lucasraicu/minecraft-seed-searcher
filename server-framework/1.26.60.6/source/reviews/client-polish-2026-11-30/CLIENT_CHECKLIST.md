# Client checklist: client polish (Parts A1–A4)

> **Current build mode (stock Bedrock):** Economy renders all menus, confirmations, modals, profiles and hero screens as standard Bedrock stock forms (`customUiEnabled() === false`, custom JSON-UI overlays retired from `economy_rp/ui/`). VCMC and Advancements keep their own screens. See [PLAN.md](PLAN.md), [MENU_COVERAGE.md](MENU_COVERAGE.md), and [STYLE.md](STYLE.md).
> **Qualification status:** `clientQualified: false`. Current-source native qualification and **all physical phone, tablet, keyboard/mouse and controller outcomes remain pending / unverified**.

Use a test world with the current build. Do each section once per device. Mark
**✓**, **✗** or **–** (not reachable) and add a note for anything that looks off.
Screenshots of anything marked ✗ help most.

| | Phone | Tablet | Windows PC | PS5 controller |
|---|---|---|---|---|
| Device / model | | | | |
| OS | | | | |
| GUI scale (Settings → Video) | | | | |
| UI profile (Pocket / Classic) | | | | |
| Date tested | | | | |
| Tester | | | | |

PC and controller can wait; release stays "not client-qualified" until all four columns are done.

## Current stock candidate (stock Bedrock) — active device checks

Run all player-facing rows below with **two ordinary Survival players** (`member` permission, `/gamemode survival` and deopped — never operators). Keep a separate operator account only for initial test-world setup or starting the Crown calendar if needed. Record actual physical results per input; leave unverified cells blank.

| Area | Check | Phone (touch) | Tablet (touch) | PC (keyboard / mouse) | Controller (PS5 / DualSense) |
|---|---|---|---|---|---|
| **Two ordinary Survival players** | Both testers join as deopped Survival `member` accounts, open player menus (`Bank · Teller`, `Server Card`, `!teams`, `!bounty`), confirm `/economy:admin` is denied, and confirm each player sees only their own claims, collections, and stall-selection labels/particles | | | | |
| **Teller opening** | Use a downstairs Bank Teller: `Bank · Teller` opens cleanly as a stock form showing balance, pending earnings (only if present), the configured diamond exchange rate, and all buttons reachable by scrolling (Deposit, Withdraw, Transfer, Collect earnings, Activate/replace card, Services, Recover items, Netherite template, Ready to collect, Open a stall when eligible, Teams, Land claims, Bounties, Rules & fees, Close). Close-only error/unavailable notices show one `Close` button and release the session cleanly | | | | |
| **Explicit cancel / Back** | On Teller sub-screens (`Transfer coins`, `Server Card Services`, `Pending Item Recoveries`, `Rules & fees`) and `Server Card → Transfer Coins`, press `Back` (or `Back to Teller` on two-choice notices): returns once to the parent menu in the same session with no coin/item change. On any `MessageFormData` confirm or two-choice notice, press `Cancel` or `Close`: nothing is confirmed and nothing changes | | | | |
| **Native close (`Esc` / `B` / `X`)** | Close any open menu, modal input/slider, or confirm via native `X` / outside tap / `Esc` / `B` (Circle): never confirms, changes no coins/items, does not reopen the parent menu, and reopening the teller or Server Card immediately afterward succeeds (no stuck active-menu lock) | | | | |
| **Long title / icon / scroll / focus** | Long `Area · Screen` titles (>32 chars) truncate cleanly in the header and show in full in the body without `§` color leaks; all buttons/items show valid icons (no blank/missing art); long lists and `Rules & fees` scroll cleanly to `Back`/`Close`; keyboard (`Tab`/arrows/`Enter`) and controller (D-pad/Stick) show visible focus starting on the main action, reach every row/page control, and confirm `MessageFormData` `button1` vs `button2` visual order | | | | |
| **Team role & standalone chat** | Across two Survival accounts covering **Owner**, **Officer**, **Member**, and **solo**: create a team, invite via picker, accept/decline, apply, accept/decline application, change roles, remove member (immediate team-base access loss), owner handover/disband, and leave. Open Teams via **standalone chat** (`!teams`, `!team`, `!crowns`, `!teamcache`) as well as Teller/Server Card `Teams` button; confirm chat launch retries cleanly when chat closes, **Team chat** delivers only to online current teammates, and `Land claims` / `Bounties` / `!help` work | | | | |
| **Colosseum** | Open the Attendant menu and enter a casual/1v1 or 2-fighter match. Watch the countdown and match clock, confirm pre-fight swings are blocked, then during Fight in the active pit confirm an **actual swing** by an opponent deals damage and **self Harming** (splash potion of Harming thrown at yourself) deals damage, then check the outcome and return route. Two-player passes do not cover 2v2 cases (four participants required below). | | | | |
| **Colosseum 2v2 (4 participants)** | Requires **four participants** in an active 2v2 match (cannot be covered by the two-player pass alone). During Fight in the active pit, confirm **teammate Harming** (splash potion of Harming hitting a teammate) and **blocked friendly arrows** (shooting a teammate with a bow/crossbow deals no damage, while arrows hitting opponents still deal damage). | | | | |
| **Hunting Cache** | On a winning team with a saved Hunting Cache: verify an eligible **Owner or Officer**, or a saved award's assigned collector, can collect `economy:hunting_cache` from `!teams → Saved hunting caches` (1 free slot), inspect its custom item icon and label on each device, try using it outside the team base (refused with `"Use this inside your team base."` and item kept), then place inside the team's own base (places one single chest matching the frozen team size, consumes the item, and a second collector or copied item places nothing) | | | | |

---

## Setup for the final player walkthrough

1. The existing Central Town already has a commissioned bank, 40 linked stalls, arena, bounty board and gazebo. Verify those locations there. For a fresh flat world, join as setup operator. Open `/economy:admin` → **Bank Setup & Commission** → **Placement Preview**. Choose a clear footprint, review the survey, and select **Confirm Placement**. Run **Finish Bank Setup** and follow its prompts until it reports commissioning is complete. Use **Link Counter & Shelf** for the stalls you will test. Under **Structure Placement**, place the arena, bounty board and gazebo before checking their screens.
2. Keep one account as the setup operator. Use member permissions for player-facing checks. If a tester joined with operator permission, use the Mac command below to make that tester a regular player. Replace `Test Gamertag` with their exact name. Check that the tester can open a player menu and is denied access to `/economy:admin`. Run the player-facing rows with that account.
3. On devices with **Add Server**, use the address bound to the test container. The current town uses **100.64.128.103** over Tailscale and UDP port **19142**. A new flat test world may use a different binding. This world has LAN discovery disabled. If the PS5 cannot reach the server through your existing setup, mark that column **–** and record it as untested.

```bash
/Applications/Docker.app/Contents/Resources/bin/docker exec device-18pack-test sh -c 'echo "deop \"Test Gamertag\"" > /srv/bds/poc-console'
```

## 1. Everywhere (spot-check on any 3 menus)

| Check | Phone | Tablet | PC | PS5 |
|---|---|---|---|---|
| Titles read "Area · Screen" and aren't cut off | | | | |
| No dark-grey text that's hard to read | | | | |
| Main action is the first button; Back/Close is always last | | | | |
| Red buttons are only for things you can't undo, and never first | | | | |
| No text is cut off or only readable while holding a button: note every label that is (long names should wrap or show in full on the next screen) | | | | |
| Nothing says "Tap" or "Click" | | | | |
| Closing a menu (Esc / B / closing the window) never confirms anything | | | | |

## 2. Bank

| Check | Phone | Tablet | PC | PS5 |
|---|---|---|---|---|
| On the final candidate, reach Deposit, Withdraw, Transfer and Collect earnings from the same scrolling teller menu. | | | | |
| Teller body shows balance, pending earnings (only if any) and "1 diamond = 10 coins" | | | | |
| Scroll the teller menu to reach card activation or replacement, card services, item recovery and the Netherite template. Visit the auction host to bid and collect a Crown Auction reward. | | | | |
| Market Directory wall (left): readable from the entrance; using it opens the market | | | | |
| Wealth Rankings wall (right): readable from the entrance; opens the rankings | | | | |
| After a competition launches, the right wall alternates every 10 s between Wealth Rankings and Weekly Crowns. Watch a full 20 s cycle: both readable, nothing clipped | | | | |
| Weekly Crowns with a long team or player name, a tie ("+1 tied") and the pending state ("awaiting results" / "held for staff review") | | | | |
| Special Requests wall (small): readable, not hidden by trim or lights; opens Item Requests | | | | |
| Old "ATM", "Tickets" and "CEO Mr. steve2443" signs are gone; Teller 1–5 signs remain | | | | |
| Nether Portal Hub entrance has no blank sign | | | | |

## 3. Stalls and shop

| Check | Phone | Tablet | PC | PS5 |
|---|---|---|---|---|
| Item icons show the real item (no brown books) | | | | |
| Owner menu: My listings, List an item, Preview as customer, Stall settings, Close | | | | |
| Stall settings include Rename, Upgrade and Abandon. Check restocking, shelf and pack controls where available. New and existing listings show a single base price. | | | | |
| Shop list shows price per row; names readable (e.g. "Arrow", not "arrow") | | | | |
| Purchase confirm shows price and balance after; button says "Buy for N coins" | | | | |
| Server Card, grave key, achievements book and grave blocks can't be listed | | | | |

## 4. Item Requests board

| Check | Phone | Tablet | PC | PS5 |
|---|---|---|---|---|
| Main: Post a request, Browse open requests, My requests, Close; shows "open requests: X of Y" | | | | |
| Each request row: item, reward, time left, who asked | | | | |
| My requests shows plain status (Open, Delivered: collect it, Expired, refunded…) | | | | |
| Posting / delivering / cancelling / collecting each show a confirm screen | | | | |
| With slots full, the message explains how to get more | | | | |
| On-screen keyboard doesn't cover the quantity/reward boxes (touch) | | | | |

## 5. Bounty Board

| Check | Phone | Tablet | PC | PS5 |
|---|---|---|---|---|
| Floating label above the lectern readable from the normal approach; ≤5 lines; says "Use the board for details" | | | | |
| Main: Browse targets, Post a bounty, My contributions, My trophies, Hall of Fame, Rules & fees, Close | | | | |
| Targets list pages; each row shows the target's reward/expiry | | | | |
| Post a bounty: confirm shows reward + fee = total and balance after | | | | |
| Cancelling a contribution asks for confirmation first | | | | |

## 6. Gravestone (die in survival with a few items, one renamed with a long name)

| Check | Phone | Tablet | PC | PS5 |
|---|---|---|---|---|
| First screen: short summary, Collect items, View contents, Remove gravestone (red), Close | | | | |
| View contents: readable names ("Iron Ingot"), pages of 8, Back returns to the first screen | | | | |
| Collect with a full inventory: leftovers stay in the grave | | | | |
| Remove gravestone: confirm states how many items will be deleted; "Keep my gravestone" cancels | | | | |
| Holding the grave key shows directions on the action bar, but a warning (e.g. a claim denial) replaces them | | | | |
| Die in flowing lava with an identifiable expendable item. Record what happens to the lava, where the grave appears, and whether the owner can recover the item. | | | | |

## 7. Land Claim

| Check | Phone | Tablet | PC | PS5 |
|---|---|---|---|---|
| Transfer ownership: picking a player shows a confirm naming them; Cancel keeps the claim | | | | |
| Remove member: confirm names the member; cancelling keeps them | | | | |
| Ban player: confirm first; cancelling bans no one | | | | |
| Claim editor: "Published: Yes/No" colour doesn't spill into the next line | | | | |
| Claim mode message says "Hit or use a block" | | | | |

## 8. Action bar (above the hotbar)

| Check | Phone | Tablet | PC | PS5 |
|---|---|---|---|---|
| Walking near the world border: the border warning isn't replaced by other messages | | | | |
| While hunting with a bounty compass: "Combat not authorized" replaces the tracker briefly | | | | |
| Entering/leaving Central Town or a civic zone shows briefly, then the tracker or balance returns | | | | |
| A Stalkers scare doesn't wipe a message that appeared after it | | | | |
| The coin balance returns when nothing else is showing | | | | |

## 9. Input-specific

| Input | Check | Result |
|---|---|---|
| Touch | Buttons easy to hit; red buttons not right next to the main action | |
| Touch | Long lists scroll by dragging | |
| PC | Mouse wheel scrolls long menus; Esc closes without confirming | |
| PC | Text boxes accept typing; Enter submits | |
| PC | Keyboard only, no mouse: open a paged menu (e.g. Item Requests → Browse), move focus with arrows/Tab, go to the next page, open an item, press Back, then dismiss with Esc. Focus is always visible, Enter picks the focused button, Back returns one level, Esc never confirms | |
| PS5 | First focus lands on the main action | |
| PS5 | D-pad reaches every button; B/Circle goes back and never confirms | |
| PS5 | Confirm-screen button order: note which button is focused first | |

## 10. Known items (not failures)

- Some block icons (grass, leaves) may look flat at button size.
- VCMC voice menus keep their own look.
- The admin menu keeps its long list (operator-only); only Close moved to the end.

- [ ] On the same screen, trigger a title and an advancement toast with voice linked and a Stalker overlay active. Verify all four remain legible. Open both a VCMC form and an Advancements form afterward and verify their controls.


## Teams and team bases (two devices; type `!teams` in chat)

Use at least one device as a regular member, not an operator. Teams only open from chat
in this build; buttons come later (plan C6). The numbers glued to words in these menus
("up to32 characters") are already known and planned for a fix.

| Check | Phone | Tablet | PC | PS5 |
|---|---|---|---|---|
| Create a team; invite the second player from the Invite Player picker; confirm an online invited player receives the invitation notice and accepts from Invitations | | | | |
| Second route: Browse teams → Apply to join; an officer accepts or declines from Applications | | | | |
| Both members can build and open a chest in a team base; a third, non-member player is refused | | | | |
| Remove a member: their base access ends at once. If they had brought a solo base, note what happened to it | | | | |
| Leave a team: the 24-hour cooldown is explained; an owner with teammates is told to hand over leadership first | | | | |
| Teammates can't damage each other in the wilderness; a solo player can make only one base, a team two | | | | |
| `!teams` opened straight from chat: does the menu ever fail to appear? (known issue; note how often) | | | | |
| `!crowns` and the Weekly Crowns wall: readable; note anything missing or glued text | | | | |

## Leaving mid-fight (two devices)

Close the app fully (don't just pause) to leave, then rejoin. Record where the player
reappears, what is in their inventory, and any message.

| Check | Phone | Tablet | PC | PS5 |
|---|---|---|---|---|
| Arena 1v1: one player leaves mid-match. The other is told they won; the leaver rejoins outside the arena with their items, and their stake is lost | | | | |
| Arena 2v2 (requires four participants; not covered by a two-device pass alone): a player leaves while still alive; their partner wins alone and gets the whole team purse | | | | |
| Wilderness: get hit by the other player, leave within 10 seconds, rejoin. Your character dies on return, a Grave holds your items, the other player gets the kill | | | | |
| Same, but wait 15 seconds before leaving: no penalty on return | | | | |
| Same, but leave while standing inside your own claim: no penalty on return | | | | |

## FFA spectator potion impact

On the device world, join FFA with two fighters and a third player watching. Once Fight appears, have the spectator throw a splash potion of Harming near a full-health fighter in the pit. Record whether the splash lands, the fighter’s health before and after, whether both fighters stay in the pit, and whether the round continues. Mark the check pending until you have observed it on a client.

| Phone | Tablet | PC | PS5 |
|---|---|---|---|
| | | | |

## Cross-pack milestones

Use an account that has not yet earned the milestone. Open **Server Milestones** before each action to establish its starting state. Check that the matching entry unlocks afterward and is still unlocked after rejoining. If a required voice link or encounter is unavailable, mark the row **–** and note the missing prerequisite.

| Milestone | In-game action | Phone | Tablet | PC | PS5 |
|---|---|---|---|---|---|
| Loud & Clear | Complete VCMC’s proximity voice account-link flow and wait for VCMC to confirm the link. | | | | |
| Don’t Blink | In Survival in the Overworld, maintain eye contact with a cave Stalker or tree-peek Stalker until it retreats in response to your gaze. | | | | |
| Back from the Dead | In Survival, die with an identifiable item. Return to your own nonempty grave with the Grave Key, collect the item, and verify it reached your inventory. | | | | |

The operator can switch the tester into Survival with `/gamemode survival "Test Gamertag"`.

## Post-change phone and two-player checks

Complete these together after the candidate is qualified and staged. Record the
candidate version, device and account role before starting.

| Check | Expected observation | Result |
|---|---|---|
| Add a second listing while another player watches the stall | The first item stays visible, the second appears and no hopper is visible from either side. | |
| Create a pack from multiple stacks, go Back, then confirm | Selected quantities survive Back. The price applies to the whole pack and the cashier takes exactly the confirmed contents. | |
| Buy two copies from a second account | Each costs the displayed base price. Buyer and seller see the correct delivery and earnings. | |
| Collect a grave, make a teller withdrawal, fill a request and collect a reward | The inventory or equipment updates within about one second. Reopening each screen confirms the final count. | |
| Start the Crown calendar as operator and open it as a member | The member sees today's lot and close time. A 50-coin peek reveals up to three later lots and reopening it that day is free. | |
| Delete a restock template that has unused items | Its listing stays on sale. The seller can collect the unused stock from the teller. | |

## End the session

From Terminal on the Mac, send Bedrock its stop command and wait for the process to exit. This keeps the world and container available for the next device.

```bash
/Applications/Docker.app/Contents/Resources/bin/docker exec device-18pack-test sh -c 'echo stop > /srv/bds/poc-console'
/Applications/Docker.app/Contents/Resources/bin/docker wait device-18pack-test
```

Resume the same world with `/Applications/Docker.app/Contents/Resources/bin/docker start device-18pack-test`.

### Final player checks for the December 1 candidate

Run on the packaged candidate after the outstanding native qualification. Record player, device, UI profile, GUI scale and observed result.

- [ ] Open the Server Card, teller and gazebo. Find Teams, Land claims, Bounties, Ready to collect and Collect auction winnings. A second player only sees their own claims and collections.
- [ ] At the teller, select Open a stall with two players. Each sees only their own particles and nearby position labels. Crouch on the same spot and confirm. Only the winner pays and receives the chosen shelf. Check step-off, cancel, timeout, rename and release.
- [ ] Append stock to a partly filled shelf while the other player watches from the front and both sides. The first item stays in view. Check above the shelf for visible transfer machinery.
- [ ] Compare a private team base with a published one. Open the directory and claim-boundary preview. Check the true far corners at walking height and confirm a second player sees no preview. Verify grace, reclaim, invitations and offline notices with the prepared clock fixtures.
- [ ] Check the one-minute counterattack HUD from both accounts, including the last second. Try a legitimate hunter logout on a test account and an exempt protected-base logout. Confirm the winner receipt and losing hunter’s compass behaviour after rejoining.
- [ ] Collect a new Hunting Cache with one free slot. Try it outside the team base and at a boundary. Place it inside, check the chest against the saved winning team size, and check the icon and label on the phone. A second collector or copied item cannot place a second chest.
- [ ] Tap the entrance attendant and use the ranked/practice choices. Reopen the first-join guide with !help and inspect weekly winners, tied titles and profile privacy from both clients.
- [ ] On the disposable UI-spike clone, record Pocket and Classic screenshots of the marked action and modal, an ordinary form, the VCMC voice screen and the actual Advancements tree. Check touch focus, text input, scroll and Back. Toggle the prototype off and reopen both test forms. Open `!uipreview stall`, tap each of the six cards and navigate to the single-listing second page. Check that empty cells cannot receive focus. In a candidate shop, enable the shop grid in Bank Administration, inspect one listed item and go Back. Open a second page, confirm the right item and price, then switch back to the stock list.
- [ ] After the map spike passes the stopped-record test, inspect the mounted map on a phone before and after the white-to-red terrain change. Confirm frame orientation, the changed patch and the untouched adjacent patch with the same zoom.
- [ ] Confirm that a renamed owner still receives the protected-base exemption and a different player using the old display name does not inherit ownership. Test an uncertain legacy house with an operator present.

### Map wall overlay (final two-player session)

Before the overlay check, the setup operator opens **Town Map Wall → Mounting Grid** and confirms that the candidate records all 64 tiles as mounted and unlocked. Match the signed map IDs to the stopped-world wall audit. Have one ordinary player stand within 16 blocks of the wall while the other player moves in the Overworld.

- [ ] Watch the wall while another player crosses a tile edge, changes dimension and disconnects. Check the dot moves to the correct tile and disappears when appropriate.
- [ ] Check a published solo base and a published team base. Each shows one readable name, including when a base spans two tiles. Check that a rename replaces the old label and making a base private removes it.

- [ ] At the finished monument, check the northwest and southeast map corners against the final Overworld border. The corner blocks are (−1088, −1088) and (959, 959).

## Post-Part-1 build (December 2) — run these first

Build: the requalified candidate (runs 170–194) in the 18-pack order. Record device, GUI scale, Pocket/Classic profile and outcome for each row.

- [ ] **Confirm the phone loaded this build's resource pack** (the Economy RP kept version 1.3.2 while its files changed, and `texturepack-required=false`): before testing, clear the phone's cached resource packs (Settings → Storage → cached packs), join, have an operator turn **Enable custom menus** on, and confirm one unmistakable new custom screen (the teller side panel with balance). Then switch back off and continue.
- [ ] **Map controller started on both boots**: after the final capture boot and again after the restore boot, an operator opens Town Map Wall → **Refresh status** and it opens (a healthy Economy boot alone does not prove the map scheduler installed).
- [ ] **Textures stored as JPEG data in .png files**: the Stalkers hunt flash and under-bed jumpscare (HUD) and the Clear Glass pack icon display correctly.
- **Known issues in this build (custom menus ON only; fixed in the follow-up build):** the custom item-request confirm omits the maximum damage and exact enchantment conditions (the request still posts with them; use the stock confirm to review them), and the seller's shop preview loses its "Customer preview" label (purchases are still disabled there).

- [ ] **Custom menus OFF (default).** Teller, a shop, a transfer, Land Claim and the VCMC voice menu open as normal stock windows. The Advancements tree keeps **its own** custom screen (that pack routes it there); pass = it renders and responds as before. The new resource-pack router is loaded even with the switch off; if any menu is blank or broken, stop and report (fallback: restore the previous `server_form.json` and `_ui_defs.json`).
- [ ] **Changed-tile map refresh.** Place or break a surface block in a tile away from the town, then (operator) Town Map Wall → **Redraw changed tiles now**. The wall tile updates; **Refresh status** shows TPS, tiles waiting and the last run.
- [ ] **Surveyor visibility** while a refresh runs: look from the ground and from high ground near the refreshing tile. Note any floating map, name tag, player-list entry or join/leave chat message.
- [ ] **Night-skip** while a refresh runs: at night one player sleeps; the night must still skip. Record the result either way.
- [ ] **TPS limits** (operator): Refresh status → Change TPS limits. Save valid values, confirm an invalid pair (stop not below start) is refused, and confirm the values survive a restart.
- [ ] **Claim notices**: walk in and out across a claim edge (enter and leave), dig more than 35 blocks below the base level ("below protected depth" leave notice) and climb back up (enter notice).
- [ ] **Claim overlap**: try to claim an area overlapping a neighbour's claim at a different height; it is refused before any confirm screen.
- [ ] **Rename label**: a solo owner who changed gamertag logs in; the directory and wall label show the new name.
- [ ] **Join-and-leave**: join and disconnect immediately; the operator confirms the server log has no spawn-handler errors.

## Part B. Custom form layouts (draft rows; agent C build)

Setup: the Economy RP from this build in the same 18-pack order. As the setup operator, open
`/economy:admin` and choose **Enable custom menus** (the old "Enable shop grid" button). Use a
member account for the rows below. Run each row twice on phone and tablet: **Pocket** and
**Classic** UI profile, each at the **smallest** and the **largest** GUI scale. Mark P-min / P-max /
C-min / C-max. PC (mouse/keyboard) and controller columns stay open until run.

| # | Screen (how to open) | Check | Phone | Tablet | PC | Controller |
|---|---|---|---|---|---|---|
| B0.1 | Any marked menu | Content log has no JSON UI parse or binding errors after joining and opening a menu | | | | |
| B0.2 | Any marked menu | Frame sits inside the safe area; the header shows the area icon and "CAPTION  Screen"; no marker characters or stray colour codes are visible | | | | |
| B0.3 | Any marked menu | Esc / B / the close X closes the form and nothing is confirmed | | | | |
| B0.4 | Kill switch | Choose **Use stock menus**, reopen the teller, a shop and a transfer: stock windows, same buttons and wording as Part A | | | | |
| B0.5 | Coexistence | With custom menus on: a VCMC voice menu, an Advancements screen and an unmarked form (Land Claim, admin menu) look exactly as before | | | | |
| B1.1 | Teller (use the teller) | Side panel: "Available balance", balance in gold, waiting earnings or a maintenance/setup notice; rows show icon, label and detail; list scrolls by drag/wheel; Close at bottom left | | | | |
| B1.2 | Teller → Transfer coins | Recipient list in the template; Back works; paging buttons and "Page x of y" appear only with more than 8 recipients | | | | |
| B1.3 | Transfer amount | Native text field inside our frame and header; keyboard opens; submit and close behave as stock | | | | |
| B1.4 | Confirm transfer | Left: "Send to …", amount; right: Recipient, Transfer fee, Balance after rows; **Send coins** bottom left, **Cancel** bottom right; only Send coins sends | | | | |
| B2.1 | Shop catalog (a linked counter) | Six cards with icon, name and "N for X coins"; long item names stay inside the card; Back left, page label and Next right | | | | |
| B2.2 | Shop catalog, last page with 1 item | One card shows; the other five cells are blank and can't be focused or tapped; Previous page works | | | | |
| B2.3 | Shop → card → details | Detail screen in the list template; Back returns to the same grid page | | | | |
| B2.4 | Stall → My listings (owner) | Side panel stall name and listing count; rows show item and price | | | | |
| B2.5 | Stall buyer list (stall_ui) | Side panel "Seller" and name; "not enough coins" detail readable | | | | |
| B3.1 | Item Requests board | Side panel "Your open requests n of m"; three rows | | | | |
| B3.2 | Open requests / My requests | Rows "N × Item" with reward and time left / status; empty state text shows in the side panel when there are none | | | | |
| B3.3 | Post a request | Item search and amount modals inside our frame; confirm shows Reward held, slots, expiry rows | | | | |
| B4.1 | Bounty board | Side panel "Wanted board / n active"; rows; Close | | | | |
| B4.2 | Bounties → Targets | Side panel "Wanted players / n targets"; target rows with reward and expiry | | | | |
| B4.3 | Bounties → Post a bounty | Dropdown modal inside our frame; confirm shows Reward, Posting fee, Balance after, Expires; **Pay N coins** left, Cancel right | | | | |
| B4.4 | Bounties → My contributions → cancel | Destructive confirm: red-tinted **Cancel and refund**, **Keep bounty** on the other side | | | | |
| B5.1 | Teams (no team) | Side panel "No team yet"; Create Team modal in our frame | | | | |
| B5.2 | Teams (member/officer) | Side panel "Your role / Officer", member count; Leave/Disband row is red-tinted and last | | | | |
| B5.3 | Teams confirms (leave, invite, apply) | Confirm template; body lines appear as rows on the right | | | | |
| B6 | Generic screens (Crown Auction, Colosseum, lottery, profiles) | Template renders with their stock body in the side panel; long bodies scroll; nothing clipped | | | | |
| B7.1 | Controller only | Initial focus lands on the first row / first card / the confirm action; D-pad moves predictably across the 3×2 grid and into the footer; B always cancels | | | | |
| B7.2 | Mouse only | Hover highlight on rows, cards and footer buttons; wheel scrolls both columns | | | | |

Not yet built (record as "–"): gravestone recovery grid and claim management (Land Claim/grave
are vendor packs; they need a cross-pack switch first), player/team profile stat tiles,
progress bars and trophy case.
