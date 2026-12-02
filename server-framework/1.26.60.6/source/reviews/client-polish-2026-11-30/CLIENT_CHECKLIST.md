# Client checklist: client polish (Parts A1–A4)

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

---

## Before the first walkthrough

1. Join the fresh flat world as the setup operator. Open `/economy:admin` → **Bank Setup & Commission** → **Placement Preview**. Choose a clear footprint, review the survey, and select **Confirm Placement**. Run **Finish Bank Setup** and follow its prompts until it reports commissioning is complete. Use **Link Counter & Shelf** for the stalls you will test. Under **Structure Placement**, place the arena, bounty board and gazebo before checking their screens.
2. Keep one account as the setup operator. New players on this candidate join as operators. After the second account has joined, use the Mac command below to make that tester a regular player. Replace `Test Gamertag` with their exact name. Check that the tester can open a player menu and is denied access to `/economy:admin`. Run the player-facing rows with that account.
3. On devices with **Add Server**, enter the Mac’s current Wi-Fi address (run `ipconfig getifaddr en0` on the Mac) and UDP port **19142**. This world has LAN discovery disabled. If the PS5 cannot reach the server through your existing setup, mark that column **–** and record it as untested.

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
| Teller: Deposit, Withdraw, Transfer, Collect earnings, Crown Auction, More services, Close | | | | |
| Teller body shows balance, pending earnings (only if any) and "1 diamond = 10 coins" | | | | |
| More services: Activate or replace card, Bank Card Services, Recover items, Netherite template, Back | | | | |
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
| Stall settings: Rename, Upgrade, restocking/shelf if present, Pack, Quantity offers, Abandon (red, last) | | | | |
| Shop list shows price per row; names readable (e.g. "Arrow", not "arrow") | | | | |
| Purchase confirm shows price and balance after; button says "Buy for N coins" | | | | |
| Bank card, grave key, achievements book and grave blocks can't be listed | | | | |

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
| Create a team; invite the second player by exact name; they accept from Invitations. Note: the invited player gets no message (known) | | | | |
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
| Arena 2v2: a player leaves while still alive; their partner wins alone and gets the whole team purse | | | | |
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

## End the session

From Terminal on the Mac, send Bedrock its stop command and wait for the process to exit. This keeps the world and container available for the next device.

```bash
/Applications/Docker.app/Contents/Resources/bin/docker exec device-18pack-test sh -c 'echo stop > /srv/bds/poc-console'
/Applications/Docker.app/Contents/Resources/bin/docker wait device-18pack-test
```

Resume the same world with `/Applications/Docker.app/Contents/Resources/bin/docker start device-18pack-test`.
