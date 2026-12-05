# Client-side polish plan — 1.26.60.6 release stack

Status: **PROPOSED — not approved for implementation.**

The plan has two parts, run in order (user decision, 2026-11-30):

- **Part A — Polish.** Audit, house style, flow fixes, structures, verification, all on
  the stock Bedrock form window.
  - Phase A1 is read-only and may start once the user approves this plan.
  - Each later A phase needs the user's approval of the A1 findings first.
- **Part B — Custom form UI (JSON UI redesign).** Starts **only after** the user has
  tested Part A on phone/tablet and explicitly approves starting Part B. It has its
  own mockup approval gate.

Working mode follows `AGENTS.md`: the user's task-mode phrase decides between
Antigravity workers and direct Codex work. If none is given, ask. Read
`CODEX_HANDOFF.md` first; do not reopen decisions recorded in its section C.

## Objective

Make every add-on in the release stack practical, visually correct and uncluttered on
the client: short, clear menus; no raw lang keys, missing textures or leaking `§`
formatting; notices that don't overwrite or pile on each other; structures and signs
that are easy to find and use. Then (Part B) give the menus a branded, professional
custom look. It must work on touch now and on PC (mouse/keyboard) and controller
(PS5) later.

## Scope

Release inventory: `reviews/competitive-survival-2026-10-28/RELEASE_STACK.json`
(19 packs, `clientQualified: false`).

| Add-on | Source | May change? |
|---|---|---|
| Economy (bank, teams, stalls, requests, auction, arena, compasses, HUD) | `server-addons/economy/src`, `economy_rp` | Yes |
| Server Milestones / town | `server-addons/server_milestones` | Yes |
| Gravestones | `server-addons/compatibility/vendor/grave` | Yes (presentation only — see constraints) |
| Advancements | `compatibility/vendor/advancements` | Yes |
| Land Claim | `compatibility/vendor/landclaim` | Yes |
| World Border | `compatibility/vendor/worldborder` | Yes |
| Stalkers | `compatibility/vendor/stalkers` | Yes |
| **VCMC voice** | `compatibility/vendor/vcmc`, `dedicated/vcmc-server` | **No — user: keep as is.** Audit and record only. If VCMC fights another pack for a channel (e.g. actionbar), change the other pack. |
| Dynamic Light, ClearGlass, Brewing Potion Guide | release-compatibility-dist | Visual-only: check for conflicts, change only to fix a defect |

Structures in scope: **both** the spawn town **and** structures placed by add-ons
(graves, claim markers, etc.). The town includes:

- **Bank:**
  - tellers
  - stalls and their listing shelves
  - the three wall screens (`runtime/bank_screens_layout.ts`):
    - Market Directory, 10×5, left entrance wall
    - Wealth Rankings, 10×5, right entrance wall
    - Special Requests, 6×2, former ATM/Tickets wall
- **Civic structures** (`runtime/civic_structures.ts`, `runtime/civic_catalog.ts`):
  - Arena/Colosseum
  - Lottery Gazebo
  - Nether Portal Hub
  - World Map Monument
  - **Bounty Board** monument: a standalone structure outside the bank. Its floating
    label is in `gameplay/civic_board_labels.ts` and its menus are in
    `gameplay/combat_ui.ts`; `!bounty` in chat also opens it.

Out of scope:
- live-server deployment and live-world edits
- new gameplay features
- changes to economy rules or prices
- HUD JSON UI (`hud_screen.json`): Stalkers, VCMC and Advancements already override
  it, and the actionbar problem is solved by the notice queue instead

## Bedrock constraints

- Server forms (`ActionFormData`, `MessageFormData`, `ModalFormData`) are drawn by the
  client. In Part A we control form type, title, body text, button order, labels,
  icons and the number of items per form. Part B's JSON UI adds control of layout,
  panels, grids, images and focus order. We never control the on-screen keyboard or
  the player's GUI-scale and UI-profile settings.
- **The server form screen is already customised by two packs in the stack** (see the
  release-stack RP copies):
  - **VCMC RP 2.2.4** (`pack_73f2c582…/ui/server_form.json`, ~35 KB) **replaces
    `long_form` and `custom_form` outright**. It routes its own forms by testing for
    `VCMC` in `#title_text`.
  - **Advancements RP 2.0.6** (`pack_c7d8e9f1…/ui/server_form.json`) adds its factory
    via `modifications` on `main_screen_content`, routed by `CUSTOMUI:BA` in the title.
  - Part B must coexist with both:
    - follow the Advancements pattern (a `modifications` insert routed by our own
      title marker)
    - **never redefine `long_form` or `custom_form`**
    - never touch VCMC's files
    - hide the default/VCMC form only when our marker is present
- The **actionbar holds one message**. Concurrent writers overwrite each other, which
  is the most likely source of flicker and clutter. Titles/subtitles behave the same way.
- Without JSON UI, form text has no layout control beyond `§` codes and newlines. Long
  item names wrap unpredictably on narrow phone screens.
- Resource-pack stack order decides which pack wins when two override the same
  texture or lang key.

## Hard constraints from approved decisions

- Gravestone behaviour stays as approved in `CODEX_HANDOFF.md` §C: owner-only direct
  transfer, leftovers remain, contents preview + permanent-loss confirmation +
  stale-state recheck before discard, no ground drops. Polish changes only order,
  wording and screen structure. The recovery, revision and uncertainty fences in
  `grave-recovery.js` must not change.
- Arena, treasury, request, stall and auction rules in §C are fixed. Change their
  presentation only.
- Extend the existing notice code (`economy/src/runtime/hud_notice.ts`,
  `gameplay/wealth_hud.ts`) rather than adding a parallel system. Reuse the findings in
  `reviews/advancement-toast-duration-2026-10-28/`.
- Preserve the dirty/untracked tree. No commit, push, reset, stash or clean.

---

# Part A — Polish (stock form window)

## Phase A1 — Inventory and automated audit (read-only)

1. **Surface inventory.** For each add-on, produce one table of what the player sees,
   with: entry point (item use, block/entity interaction, chat command, sign, NPC),
   form chain, messages by channel (chat / actionbar / title / sound), items, blocks,
   entities, structures. Separate ordinary player, team member, team leader and
   operator paths where they differ. List every form our packs open, and which
   builder and file each uses.
2. **Static checks.** Write as scripts in this review folder; don't modify product
   source:
   - lang keys referenced but undefined in each RP's `texts/en_US.lang` (and any
     other languages shipped), and lang keys defined twice across packs
   - texture/icon paths referenced by items, blocks, entities and form buttons that
     don't exist
   - textures, lang keys or entity definitions overridden by more than one pack, plus
     which one wins under the release stack order
   - `§` codes not reset before the end of a string where the next text inherits them
   - forms with more than ~8 buttons and no paging, or body text over ~400 characters
   - every call site that writes actionbar/title/subtitle, grouped by pack, with its
     trigger frequency (per tick, per event)
   - destructive actions (discard, kick, disband, unclaim, cancel, sell, transfer)
     with no confirm step
3. **Content-log sweep.** Start the isolated test world with the full stack, using the
   existing native harness. Capture script and pack warnings and errors.
   - **Docker:** the native harness
     (`server-addons/economy/tools/bedrock/harness.py`) runs the dedicated server in
     Docker. Do steps 1, 2, 4 and 5 first; they don't need Docker. Before step 3,
     confirm Docker is running. If it isn't, ask the user rather than starting it.
4. **Touch spot-check (user, phone/tablet).** Give the user a short list of screens to
   screenshot from the current build. Use those screenshots as visual evidence.
   Always include:
   - **All three bank wall screens**, seen from the entrance, plus the menu each
     opens. The wall-screen review
     (`reviews/bank-wall-screens-2026-10-28/README.md`) records client visual
     acceptance as **pending**: nobody has confirmed the text is visible, facing the
     right way and readable, or that tapping opens the right menu.
   - **The Bounty Board** label from the normal approach, plus its main menu.
5. **JSON UI coexistence map (read-only, prepares Part B).**
   - Read both existing `server_form.json` overrides (VCMC, Advancements), the three
     `hud_screen.json` overrides and every `_ui_defs.json` in the release stack.
   - Record which elements each one defines or modifies, its title marker, and the
     RP stack order.
   - State exactly where a Part B routed factory can attach without colliding, and
     propose the marker encoding.

**Deliverable:** `reviews/client-polish-2026-11-30/FINDINGS.md`, containing:
- the inventory tables
- the static-check results
- the coexistence map
- a ranked defect list, each with severity (broken / confusing / cluttered / cosmetic),
  location, proposed fix and an estimate

**Stop and present this to the user for approval.**

## Phase A2 — House style, shared menu helper and notice policy

Write `reviews/client-polish-2026-11-30/STYLE.md` (one page).

**Shared menu helper (required — this is what makes Part B cheap):**
- Every in-scope form is built through one helper (e.g. `ui/forms` in Economy, with
  an equivalent small module in each patched vendor pack) that owns:
  - titles
  - body text
  - button labels, icons and order
  - colours
  - paging
  - confirm screens
- Menu code passes **structured data** to the helper (title parts, body lines, buttons
  with role primary/secondary/destructive/back, optional per-item fields like price,
  status, subtitle). It doesn't hand-build `§`-formatted strings.
- The helper renders that data to the stock window in Part A. In Part B the same
  helper adds the layout marker and encodes extra fields, so no menu has to be
  rewritten twice.
- Form logic, response handling, cancellation and stale-state checks stay in the
  existing code. The helper changes presentation only.

**House style rules:**

- **Colours by meaning:** success, warning, error, money/value, neutral info, and one
  accent for titles. Use readable codes only (no dark blue or dark grey on the form
  background).
- **Titles:** `<Add-on area> · <Screen>`, short enough not to truncate on phone.
- **Buttons:**
  - primary action first
  - Back/Close always last, with the same wording everywhere
  - destructive actions labelled with their consequence ("Discard 12 items") and
    never first
- **Body text:** at most 2–3 short lines before buttons. Put long lists on a separate
  "View …" screen.
- **Channels:**

  | Channel | Use for |
  |---|---|
  | Title | Rare, important moments (death/grave created, advancement, arena start/result) |
  | Actionbar | Single owner via a priority queue with minimum display time; routine updates must not overwrite time-sensitive ones |
  | Chat | Receipts (purchases, transfers, rewards) and anything the player may need to re-read |
  | Sound | Confirm, error and arrival only; no sound on routine ticks |

- **Wording:** input-neutral ("Use the teller", not "Right-click" or "Tap"). Wording
  must not depend on controller button names.

### Reference layouts (shown to and agreed with the user)

Standard menu:

```
┌──────────────────────────────────┐
│  Gravestone · Recover            │  ← Title: "Area · Screen", fits on a phone
├──────────────────────────────────┤
│  Your items from 14:32.          │  ← Body: 2–3 short lines max
│  Anything that doesn't fit       │
│  stays safe here.                │
├──────────────────────────────────┤
│  [ Collect items ]               │  ← Main action always first
│  [ View contents (23) ]          │  ← Details on their own screen
│  [ Remove gravestone ]           │  ← Destructive: never first, always confirms
│  [ Close ]                       │  ← Back/Close always last, same word everywhere
└──────────────────────────────────┘
```

Confirm screen (anything destructive or costing money):

```
┌──────────────────────────────────┐
│  Bank · Confirm transfer         │
├──────────────────────────────────┤
│  Send 50 coins to Steve?         │
│  Your balance after: 120 coins   │
├──────────────────────────────────┤
│  [ Send 50 coins ]               │  ← Says exactly what happens
│  [ Cancel ]                      │
└──────────────────────────────────┘
```

Lists longer than 8 items get **Next page** and **Previous page** buttons.

Proposed colours. The user can still change these; record the final choice in
`STYLE.md`.

| Meaning | Code |
|---|---|
| Success | green `§a` |
| Warning | gold `§6` |
| Error | red `§c` |
| Money and values | yellow `§e` |
| Normal text | white, or light grey `§7` |
| Titles | one accent colour |

Avoid dark codes (`§1`, `§8`, `§0`), which are hard to read on the form background.

House style is the default the user accepted. It covers menus and messages only;
each add-on keeps its own textures and art.

## Phase A3 — Fix approved flows, worst first

Proposed order; A1 findings decide the final list. All menus go through the A2
helper.

1. **Gravestone:**
   - first screen shows owner, item count, **Collect items** first and a one-line
     note that leftovers stay safe
   - "View contents" and "Remove gravestone" are secondary
   - the contents list pages instead of putting every stack ahead of the actions
2. **Teams and land claims:**
   - leader and member menus are distinct
   - confirm before kick, disband, leave, unclaim or transfer of ownership
   - failure messages state the reason (no permission, not your claim, overlaps X)
3. **Stall product listings** (`gameplay/stall_ui.ts`, `market_owner_ui.ts`,
   `listing_shelf_transaction.ts`, `restock_ui.ts`, `runtime/listing_shelves.ts`):
   - **Buyer view:** each listing shows item, quantity, price and seller in one
     scannable line. Long custom item names are truncated cleanly and the full name is
     shown on the detail/confirm screen. Out-of-stock listings are clearly marked or
     hidden, never sold.
   - **Seller view:** separate "My listings" from "Add listing". Price and quantity
     entry validates with a clear reason on error. Restock state and pending earnings
     are visible without digging.
   - **Physical shelves:** the displayed item and price label match the listing, are
     readable from the stall front, and update after a sale or restock.
4. **Special Item Request board** (`gameplay/special_requests_ui.ts`,
   `runtime/request_custody.ts`, `board_icons.ts`, `civic_board_labels.ts`):
   - **Browsing:** requests page cleanly and each shows item, quantity, reward, time
     left and requester.
   - **Posting:** a request shows the free/paid slot cost (1 free, then 5 for 10 coins)
     and the escrowed reward before confirming.
   - **Fulfilling:** the screen states exactly what will be taken from the inventory
     and what is paid.
   - **Own requests:** a "My requests" view with status (open, fulfilled, awaiting
     collection, expired). Collect and cancel/refund each have a confirm step and a
     chat receipt.
   - **Physical board:** the icons and labels in town are readable from the approach
     and match the live request list.
   - Request rules (escrow, 3-day expiry, 50 global cap, refunds) stay exactly as
     approved; only presentation changes.
5. **Bounty Board** (`gameplay/combat_ui.ts`, `gameplay/civic_board_labels.ts`,
   `gameplay/bounty_presentation.ts`):
   - **Menus:** bring them into the house style. Today they use their own titles and
     colours ("§6Royal Bounty Board", "§b« Back to Bounty Board") and a
     `[Bounty Board]` chat prefix.
   - **Posting:** a confirm screen shows reward + fee = total and the balance after,
     before anything is charged. Rejections give a clear reason.
   - **Floating label:** currently 5+ lines (title, subtitle, up to 3 targets, a
     "Tap for…" line) at scale 0.55. Check it on phone for readability and overlap.
     Shorten it to what's readable at that size, and make the call-to-action
     input-neutral (not "Tap").
   - Bounty rules (fees, expiry, Wanted status, terms) stay exactly as approved; only
     presentation changes.
6. **Bank wall screens** (`runtime/bank_presentation.ts`,
   `runtime/bank_screens_layout.ts`):
   - Fix any readability, orientation or tap-routing problems from the A1
     screenshots.
   - The text matches the house wording, and each screen has a sensible empty state.
   - The layout file is generated by `runtime_bank_design.py`. Change the generator,
     not the output.
7. **Other economy menus** (bank, auction, compasses, arena):
   - lists of more than 8 entries page
   - a confirm screen shows amount, recipient/item and resulting balance before any
     purchase or transfer
   - a chat receipt follows
8. **Notices:**
   - route Advancements, milestones, wealth HUD, claim enter/leave, world border
     warnings and arena countdown through the A2 actionbar/title policy
   - time-sensitive feedback (countdown, border, combat) outranks routine updates
9. **Remaining add-ons** (World Border, Stalkers, Milestones): text and channel fixes
   from the findings.

Every changed flow gets regression tests for:
- a full inventory
- very long custom item names and player names
- cancelling or closing the form (including the `UserBusy` / `UserClosed` cancel
  reasons)
- the underlying state changing while the form is open (teammate leaves, claim
  changes, grave already emptied, balance changes)
- a player without permission opening a leader or operator path

## Phase A4 — Structures and signs

Review both the town structures and add-on-placed structures. Use the structure files
and the existing creative test world; don't touch the live world.

- From the normal approach, can the player see what the place is and where to
  interact?
- Sign text is short, readable and uses the house wording.
- Interaction blocks and NPC/teller hitboxes are at standing height and easy to tap.
- Floating text (name tags, text entities) doesn't overlap other floating text or
  sit inside blocks.
- Graves and claim markers are recognisable and don't clutter dense areas.
- **Bank:**
  - from the entrance, all three wall screens are readable
  - the Special Requests screen isn't hidden under the trim or lights
  - each screen opens its own menu
- **Bounty Board monument:** from the normal approach, the player can tell what it is
  and where to interact, and the label doesn't clip into the structure.

Proposed structure changes go into `FINDINGS.md`/the fix list for user approval.
Apply them to the source structure and test world only.

## Phase A5 — Verification

**Automated** — reuse the wrappers recorded in `CODEX_HANDOFF.md` §F:
- re-run the A1 static checks and get a clean result
- a script check that every in-scope form is built through the A2 helper (no
  hand-built `ActionFormData`/`ModalFormData`/`MessageFormData` left in in-scope code)
- economy `typecheck`, `test`, `build`, `validate:pack`, `verify:dist`
- the compatibility test suite (`server-addons/compatibility`), including Grave
- the affected native/Bedrock checks only
- the isolated test world loads with no new content-log warnings

**Client** — write `CLIENT_CHECKLIST.md`, one page per input, covering only changed
flows, with blanks for device, OS, GUI scale and pass/fail:
- **Phone and tablet (touch): available now.** The user runs it. Narrow-screen
  wrapping, tap accuracy on buttons and world objects, on-screen keyboard over modal
  inputs, spacing around destructive buttons.
- **Windows PC (mouse/keyboard): later.** Pointer, wheel scroll, Esc closes the form
  safely, text entry.
- **Controller (PS5): later.** Initial focus lands on the primary action, long lists
  are navigable, back/cancel never triggers a destructive action, and focus is sane
  after returning from a detail screen. Record whether this ran on PS5 console or a
  DualSense on PC.

Keep `clientQualified` `false` until the user completes every checklist. After touch
passes, report touch as verified and PC/controller as open; don't claim all-device
qualification.

**Part A is done when:**
- zero missing lang keys or textures; pack overrides resolved deliberately
- every in-scope form goes through the shared helper
- no form over ~8 buttons without paging
- every destructive action confirmed
- one actionbar owner at a time
- all changed-flow regressions pass
- touch checklist passed by the user
- PC and controller checklists listed as open until run

**Stop. Report Part A and ask the user whether to start Part B.** Ask which screens
still feel plain after their phone/tablet testing, and use that answer to confirm or
narrow Part B's showcase list.

---

# Part B — Custom form UI (JSON UI redesign)

**Precondition:** Part A is done and the user has explicitly approved starting Part B.

Goal: in-scope forms look like one branded, professional interface instead of the
stock Bedrock window. They're built on the A2 house style and rendered through the
same shared helper. Menu content and flows come from Part A and don't change here.

## Phase B1 — Mockups (approval gate)

Produce mockup images (PNG, phone landscape and tablet sizes) for:

- **The general template.** All other forms use it:
  - framed panel
  - header bar with area icon and title
  - body area
  - styled primary, secondary and destructive buttons
  - consistent Back/Close placement
  - page controls
- **Confirm dialog template.** Amount, recipient or item, balance after, two clear
  buttons.
- **Showcase layouts.** The default list is below; narrow it using the user's Part A
  feedback:
  - **Bank:** teller main menu, transfer
  - **Stalls:** buyer listings as an item grid/cards with price, seller view
  - **Special Item Request board:** request cards with item, reward and time left;
    "My requests" with status chips
  - **Bounty Board:** target list with reward and expiry, posting confirm
  - **Gravestone:** recover screen, contents as an item grid
  - **Team/claim management**
  - **Player and team profiles** (Phase C2): stat header, crown and title row,
    achievement progress bars, trophy case

**Stop and get the user's approval on the mockups before building.** Iterate at most
twice before asking which direction to drop.

## Phase B2 — Architecture

- **Ownership:** one shared UI module in `economy_rp/ui/` (`server_form.json`
  modifications plus our own namespace file, registered in `_ui_defs.json`), with
  textures in `economy_rp/textures/ui/<our folder>/`. Patched vendor packs open forms
  through the same marker convention, so the Economy RP renders them too. Vendor RPs
  get no UI files of their own.
- **Routing:**
  - **Markers:** each form title carries an invisible marker naming its layout, e.g.
    `§r§u§i` + `SVUI:template` / `SVUI:grid` / `SVUI:confirm`. Use the encoding
    proposed in the A1 coexistence map. JSON UI selects our factory when the marker
    is present and strips the marker from the displayed title.
  - **Fallback:** unmarked forms render exactly as before, VCMC's and Advancements'
    included.
- **Script side:** extend only the A2 shared helper. It adds the marker and encodes
  extra per-button data (price, status chip, subtitle) in the existing text/icon
  fields. Menu code, form logic, response handling, cancellation and stale-state
  checks stay unchanged.
- **Kill switch:** a server config flag (operator-togglable without repacking) stops
  the helper adding markers. Every form then falls back to the Part A stock window.
  This is the safety net when a Bedrock update breaks the custom UI.
- **Coexistence rules (hard):**
  - don't redefine `long_form`, `custom_form` or any VCMC or Advancements element
  - don't edit VCMC files
  - don't touch `hud_screen.json`

## Phase B3 — Requirements for every custom layout

- **Both UI profiles:** works under Pocket and Classic, at minimum and maximum GUI
  scale, inside the screen safe-area.
- **Touch:** tap targets comfortably sized. Destructive buttons separated from primary
  ones. Scrolling lists scroll by drag.
- **Controller:**
  - explicit focus setup (`focus_enabled`, default focus on the primary action,
    focus containers for grids)
  - D-pad moves predictably through grids
  - B/back always cancels and never confirms
- **Mouse and keyboard:** hover states, wheel scrolling, and Esc closes the form.
- **Long text:** long item and player names truncate or wrap cleanly inside cards.
  Empty states are designed, not blank.
- **Modal forms** (text, number and dropdown entry) keep native controls inside our
  frame. Don't re-implement input widgets.

## Phase B4 — Build order

1. Spike: one marked `ActionFormData` and one `ModalFormData` using the general
   template, in the test world with VCMC and Advancements loaded. Prove that a VCMC
   menu, an Advancements screen and an unmarked form still render unchanged.
   **Show the user phone screenshots before continuing.** If coexistence can't be
   achieved without editing VCMC, stop and ask the user.
2. General template and confirm dialog. Switch all in-scope forms to them via the
   helper.
3. Showcase layouts, one at a time, each with phone screenshots.

## Phase B5 — Verification

**Automated:**
- everything in A5 still passes
- the test world loads with no JSON UI parse or binding errors in the content log
- a script test that every in-scope form title carries a valid marker, and every marker
  maps to a layout the RP defines
- **kill switch on:** every form opens and works in the Part A stock window
- **coexistence:** a VCMC menu, an Advancements screen and an unmarked form render
  exactly as before

**Client:** extend `CLIENT_CHECKLIST.md` with every custom layout:
- **Touch (now):** both Pocket and Classic UI profiles, smallest and largest GUI scale
- **PC and controller (later):** focus order, grid navigation, back/Esc behaviour

**Part B is done when:**
- every in-scope form renders in the approved custom layout on phone and tablet
- the kill switch and coexistence checks pass
- the touch checklist for custom layouts is passed by the user
- PC and controller remain listed as open until run

---

# Part C — After device testing (planned, user-approved 2026-11-30)

Starts after the user's device testing of the Part A release candidate. Part B starts
after C1, because the custom UI only applies to menus built through the shared helper.
The weekly town project is excluded (user decision); it would be a separate plan.

## Phase C1 — Move player-facing menus onto the shared helper

The ~97 player-facing screens listed in `MENU_COVERAGE.md` (Land Claim, Crown Auction,
arena and lottery, stall and teller sub-screens, Bounty trophies and Hall of Fame,
restocking, leaderboards and standings, teams). Tests switch from button positions to
button ids as each menu moves. Before starting, revisit **narrower native records**
(§ Deferred) with the user, since this phase changes many presentation files.

## Phase C2 — Player and team profile screens

**Goal:** one place to see who someone is on the server. Today stats are spread across
`!slayer`, `!glory`, `!teams` standings, the Wealth Registry, the Hall of Fame,
trophies, titles and the Advancements pack's own tree.

**Entry points:**
- **Your profile:** "My profile" on the teams home screen and on the bank card; `!profile`
  in chat.
- **Others:** selecting a player or team row in any standings list (weekly standings,
  Slayer, Glory, Wealth Registry) opens their profile.

**Player profile** (read-only; built with `ui/menu.ts`; a paged detail list):
- name, earned title, team (name, tag, role)
- **this week:** wealth and rank, kills, and the team's standing
- **all time:** kills, best streak, current streak and its power tier (Wind Trail,
  Rampage, Thunderclap), ascensions, Glory Elo and arena record
- **bounty:** WANTED amount if any; accepted hunts (own profile only)
- **trophy case:** weekly crowns won (with week), Hall of Fame inductions, bounty
  trophies collected
- **achievements:** server milestones (x of 16) and Advancements progress (x of total)

**Team profile:**
- name, tag, owner, members with roles (and who is online)
- team wealth and kills, this week and all time
- crowns history (Wealth or Wilderness champion weeks)
- number of team bases (never locations)
- combined achievement count

**Rules:**
- Read-only: opening a profile never changes money, items, teams or progress.
- Public information only: no coordinates, no base locations, no private hunts of
  other players, nothing not already public in standings.
- **Achievement data access:** Advancements and some milestone evidence live in other
  packs, and dynamic properties are isolated per pack (see
  `GEMINI_AUDIT_VERIFICATION.md` #1). Use the Advancements plugin API or script-event
  bridge Economy already has. Verify the data source before designing the screen, and
  show "unavailable" rather than a wrong number if it can't be read.
- Long names truncate cleanly; works on phone with the house style; paged sections.

**Tests:** own and other player, solo and team player, a player with no stats yet,
achievement data unavailable, long names; no state changes after opening any profile.

**Estimate:** about 3–5 hours, plus a native check only if new runtime hooks are needed.
It's a Part B showcase candidate (Phase B1).

## Phase C3 — "Ready to collect" and "Start here"

- **Ready to collect:** at the teller (and on the bank card), one list of everything
  waiting: pending sale earnings, delivered requests, auction rewards, hunting caches,
  trophies, item recovery. Each row opens the existing collection flow; custody and
  capacity rules unchanged. Can include the player's weekly rank line.
- **Start here:** a one-time guide on first arrival (Earn coins / Play with friends /
  Explore town), each with one achievable next step and where to go. Reopenable later;
  no new persistent HUD element.

## Phase C4 — Land Claim follow-ups and remaining audit items

**Already shipped in the 18-pack candidate** (13-item audit batch; see `AUDIT_STATUS.md`):
the unreachable milestones, combat-effect recovery, explicit resource-pack order,
maintenance toggle, civic sweep interval, deployment flag, expired-request blocking,
grave placement, entity names, registry capacity and the dead Land Claim cancel. Device
testing confirms the parts that need a client (milestones, HUD/form overlap).

**Still to do:**
- **Land Claim:** a lighter claim preview and a better published-claims directory,
  sized by what device testing shows.
- **Small audit leftovers** (the "real but low impact" rows of
  `GEMINI_AUDIT_VERIFICATION.md` not fixed yet):
  - restock counts read only the last 100 operations (add a busy-ledger test first)
  - restock templates can be paused but not deleted
  - codec fragment limit (26,000 bytes) versus hold payload limit (20,000 bytes): align them
  - treasury refill stops if the configuring admin account is fenced
  - `resolvePendingDeaths` uses `Date.now()` instead of the injected clock
  - bounty expiry at the exact boundary returns a different error code
  - stale metadata: `packages/SELECTED_PACKS.json` (Economy 1.1.0) and the compatibility-lock target
  - duplicate civic structure files across three structure folders
  - notes only, no change: `/vcmc:book admin` guide (VCMC kept as is) and the pinned `harness.py` self-test network mismatch
- **Follow-ups from the independent review of the candidate** (`CODEX_HANDOFF.md`, November 30 review):
  - Grave no longer turns `flowing_lava` into magma on death, and no rationale is recorded. Restore it or document why, after the device check.
  - Shelf refusal message: a buyer can see "Another shelf transaction is finishing" while the background restock holds the stall. Give it player-facing wording.
  - Performance nit: the shelf refresh timer in `runtime/platform.ts` fetches the player list once per stall (40 times a second). Fetch it once per pass.
  - Device-checklist additions: steps to build the test town in a blank world; explicit rows for the three cross-pack milestones (Loud & Clear, Don't Blink, Back from the Dead); testers as members, not operators, for player-facing rows.
- **v2 combat rules** (user decision 2026-12-01; v2 is the competitive-season rule set):
  - **Bring back "Turn the Tables" in v2.** If a hunter attacks their target first and
    the target kills them within **1 minute** (user decision 2026-12-01; v1 used 10
    seconds), the target gets up to 5 coins from the hunter, a 3-heart heal, and that
    hunter's licence on them is cancelled. It still counts as a kill for the weekly
    Wilderness crown.
  - **Visible countdown.** The minute starts at the hunter's first hit and **restarts on
    every later hit by the hunter** (user decision 2026-12-01), so a hunter can't hit,
    wait out the minute, then fight on safely. The window closes 1 minute after the
    hunter's last hit. Hits by the target don't restart it. The target sees an action-bar countdown: "Turn the tables: kill
    *Hunter* · 0:42". The hunter sees "*Target* can turn the tables · 0:42", so the
    rule is never a surprise. The countdown ends early if either player dies, leaves the
    wilderness or disconnects; the server's saved time decides, not the display.
    Device check: the countdown doesn't collide with the VCMC HUD or other action-bar
    messages.
  - **A dying hunter keeps their other licences.** Unlike v1, other deaths (lava, mobs,
    other players) never cancel licences. Only losing to your own target costs that hunt.
  - **Re-accepting:** same place and price as the first time: `!bounty` → target →
    Accept hunt (2 coins), with a new tracking compass. The cancelled hunt's compass
    stops tracking.
  - **Tell the hunter:** on a counter-kill, the hunter sees "*Target* turned the tables:
    you paid *N* coins and lost your hunt. Re-accept from !bounty for 2 coins." The
    target sees what they received.
  - **Bounties on the Server Card:** add a Bounties button alongside the Teams and Land
    claims buttons (C6 item 5), so players don't need to know `!bounty`.
  - **Leaving during the countdown** (user decision 2026-12-01). Normal combat-log
    tagging lasts only 10 seconds, so without this a hunter could hit, wait 11 seconds
    and log out to dodge the rule.
    - **Hunter leaves while the countdown runs:** treated as a counter-kill. The target
      gets the up-to-5 coins and the weekly kill credit; the hunter loses that hunt. The
      heal is skipped if the target is no longer in the fight. Uses the existing
      crash-safe combat-log records; a server stop or crash is never counted.
    - **Target leaves while the countdown runs:** the target loses the chance. Normal
      combat-log rules apply to them, unchanged.
    - A logout inside protected land follows the existing combat-log exemption.
  - Tests: counter-kill at 59 s after the hunter's last hit and refused at 60 s; hunter
    logout at 30 s counts as a counter-kill; hunter logout after the window does not;
    target logout ends the chance; server shutdown punishes no one; a new
    hunter hit restarts the minute; a target hit does not; countdown cleared on death, leaving the wilderness or disconnect; hunter not
    the attacker; hunter
    with less than 5 coins; other licences kept; PvE death keeps licences; re-accept
    charges 2 coins; weekly kill credit counted once; old compass stops. Combat native
    capture/restore re-run, shared with the other Economy changes.

## Phase C5 — Self-serve stalls

Full plan: `reviews/self-serve-stalls-2026-11-30/PLAN.md` (design decisions approved
2026-11-30; implementation not started).

- Empty positions stay bare floor. Players open a stall at a teller, and the shop is
  named after their gamertag (renamable later). Operator and admin views always show the
  owner's gamertag.
- For 2 minutes, only that player sees particles on every open position and number
  labels within about 12 blocks. They stand on the counter spot and crouch to choose,
  confirm, then step off within 30 seconds. The server builds the counter and shelf
  exactly, charging the 10-coin fee only at build time.
- Abandon and foreclose recall shelf items, unlink the position and remove the blocks.
- No cap on simultaneous selectors. Crash-safe build order, with startup recovery.
- The Market Directory wall gains "N stalls available · open one at a teller"
  ("All stalls taken" when full). Approved 2026-11-30.
- Needs a native budget (new self-serve capture/restore plus refreshed bank-setup,
  market and shelf evidence), approved once device testing is done.

## Phase C6 — Teams and land rules

Source: `reviews/teams-claims-review-2026-11-30/REVIEW.md`. Rules approved by the user
2026-11-30; implementation not started.

**Approved:**
1. **Joining a team declaims the player's solo house.**
   - The join, apply and invitation screens name the base and warn:
     "Your base *Name* will be unclaimed in 24 hours. Move your valuables or reclaim it
     for the team."
   - The base stays fully protected for a **24-hour grace period**, with a reminder
     notice before it lapses. After that it is unclaimed: protection, chest locks and
     access rules end, and anyone may build there or take its contents.
   - **Reclaim during grace:** the joiner may convert their own old house into a team
     base **once**, from the team menu, with a confirm screen, if a team slot is free
     (the team limit stays 2). An owner or officer may also reclaim it for the team
     during the grace period. After grace, only owners and officers may claim that land,
     like any other land.
   - If the team already has 2 bases, the join screen says so up front ("Your house
     can't become a team base and will be lost after 24 hours").
   - Replaces the current "solo base becomes team property on join" rule. Joining is no
     longer refused by the two-base limit.
   - Leaving or removal does not restore a declaimed house. A reclaimed house is a team
     base and stays with the team.
   - Crash-safe: the grace deadline is saved. Land Claim keeps the house protected
     until a saved, verified unclaim, and a server restart never shortens the grace.
2. **Only owners and officers create or release team bases.** Land Claim's create path
   checks the role, the same as edit and release do today. The one-time joiner reclaim
   above is the only exception.
3. **Senior takeover after 14 days.**
   - If the owner hasn't joined for 14 days, the longest-serving officer sees "Claim
     leadership" in the team menu.
   - With no officers, the longest-serving member gets it after the same 14 days.
   - The team gets a notice. A returning former owner becomes an officer.
   - Operators also get a "Transfer team ownership" tool.
4. **Notices and expiry.**
   - Invited players and team officers get a chat and action-bar notice when an
     invitation or application arrives, or on their next join if offline ("You have 1
     team invitation · !teams").
   - Invitations and applications expire after **7 days**.

5. **Teams and Land Claim buttons in game** (user decision 2026-11-30). Add **Teams** and
   **Land claims** to the Bank Card menu and the teller's main screen; both open the
   existing menus. Also add a `!help` chat command listing the shortcuts. The Land Claim
   menu says that a feather marks claim corners. Players should not need to know chat
   commands or the compass/stick shortcut.
6. **Clearer join and leave screens** (from Codex's audit, `TEAMS_CLAIMS_REWARDS.md`):
   - Browsing a team shows its roster, open slots, and what staying solo means.
   - The join confirmation names the exact house affected by rule 1 and who can open its
     chests after the grace period.
   - When an owner chooses Leave, the screen offers the action they actually need
     (**Transfer leadership** or **Disband team**) instead of an error after confirming.
7. **Application safety** (Codex finding, verified in `teams.ts`):
   - When a player joins or creates a team, **all their pending applications to other
     teams are cancelled**. Under rule 1, an old application would otherwise unclaim
     their house without fresh consent.
   - Players can withdraw a pending application from the team menu.
   - Accepting an application re-shows the house warning to the applicant if their land
     changed since applying.
8. **Base privacy** (Codex finding, verified in `ui-main.js`):
   - Before a house becomes a team base, the screen shows whether it is published.
   - A reclaimed team base starts **unpublished**.
   - Team managers get a Publish / Unpublish action in the team-base editor, which today
     only has Show boundary, Rename, Release and Back.
9. **Team menu reliability** (Codex finding): opening `!teams` from chat can get
   Bedrock's "busy" reply while the chat screen is still closing, and the menu silently
   disappears. Retry on busy, the same bounded way Land Claim's `forceShow` does,
   instead of treating it as the player closing the menu.
10. **Weekly results show every award** (Codex finding): the bank wall says "Use
    !crowns for all ties", but the frozen results screen lists only teams. Show all four
    categories (Wealth crown, Wilderness crown, Top Merchant, Top Hunter) with every tied
    winner.
11. **Wealth crown stays a team total** (user decision): no per-member average. No
    separate solo crown was requested.
12. **Hunting cache becomes a placeable cache item, sized by team** (user decisions
    2026-12-01; replaces the earlier per-member shares and "smaller teams split the
    whole cache" rules).
    - **Award:** the winning team gets one custom **Hunting Cache** item (new
      `economy_bp` item, max stack 1, new icon in the resource pack).
    - **Collect:** the team **owner or any officer** collects it from `!teams` → Saved
      hunting caches, from anywhere (needs 1 empty slot). First collector wins; the
      cache never expires; an operator can still reassign it with a reason.
    - **Place:** using the item **inside the team's own base** places one single chest
      filled with the prize. Anywhere else it is refused with "Use this inside your team
      base" and the item is kept. Only members of the winning team can use it; a picked-up
      or stolen item does nothing for anyone else.
    - **Contents by frozen team size** (member count saved when the crown is awarded, so
      joining later can't enlarge it). One table in code, easy to retune:

      | Item | Solo | 2 | 3 | 4 |
      |---|---|---|---|---|
      | Arrows (32 per player) | 32 | 64 | 96 | 128 |
      | Cooked beef (32 per player) | 32 | 64 | 96 | 128 |
      | Cobwebs (8 per player) | 8 | 16 | 24 | 32 |
      | Golden apples (2 per player) | 2 | 4 | 6 | 8 |
      | Shields (1 per player) | 1 | 2 | 3 | 4 |
      | Swiftness I, 3 min (1 per player) | 1 | 2 | 3 | 4 |
      | Fire Resistance, 3 min (1 per player) | 1 | 2 | 3 | 4 |
      | Chest slots used | 7 | 10 | 15 | 18 |

      Teams are capped at 4; a larger cap would need a new row.
    - **Excluded on purpose:** diamonds or diamond blocks (currency backing), shulker
      boxes, and Crown auction items (totems, enchanted golden apples, netherite,
      Mending books).
    - **Crash and duplication safety:** each item carries a unique cache id. The existing
      INTENT → DELIVERED record is reused: the item is consumed and the cache marked
      delivered only after the chest is placed and its contents verified. A copied item
      or a second use of the same id places nothing. If placement fails, the item stays.
    - The chest is placed by script as a **single** chest only (the bank storage tool
      avoids script-built double chests; this design doesn't need one).
    - Adding the item changes the resource and behavior packs, so the release stack
      gates re-run before device testing.
    - Known trade-off (accepted): the collector distributes the items to teammates.
13. **Text pass: numbers glued to words** (user decision). Fix the ~30 strings ("up
    to32 characters", "Saturday22:00", "Needs19 empty slots", and others listed in
    `REVIEW.md` issue 9) across Economy menus, the Weekly Crowns wall, announcements and
    the stall shelf screen. Add a unit test that fails if a digit is glued to a letter
    in player-facing text.
14. **Old name-owned claims move to player ids** (user decision). Claims stored under a
    gamertag (`name:<gamertag>`) are converted to the owner's player id the next time
    that player is seen, so a gamertag change can't orphan a claim. Ambiguous cases are
    left for an operator, never guessed.

15. **Rename the Bank Card to "Server Card"** (user decision 2026-11-30). The card now
    opens teams, land claims and other server services, not just banking.
    - Change only what players see: the item name in both `en_US.lang` files and about
      45 "Bank Card" mentions in 18 Economy files (teller, card menu, stalls, requests,
      listing-policy messages and others). Write "card" alone where the sentence allows.
    - Keep the internal id `economy:bank_card`, its texture key and saved card records
      unchanged, so cards already in players' inventories keep working.
    - The existing card texture can stay. A more generic icon is optional and would come
      with Part B visuals.
    - Update `CLIENT_CHECKLIST.md`, `STYLE.md` and the player guides to match.
16. **Wealth crown prize: tax-free week plus a share of the week's fees** (user decision
    2026-12-01; replaces the 20-coin half-tax Merchant Charter).
    - **Tax-free week:** for the week after the award, every member of the winning team
      pays **no 5% stall sales tax**. No cap on tax-free sales (user is not concerned
      about members selling for others).
    - **Coin share:** **10%** of all taxes and fees collected during the **week that was
      won** (sales tax, withdrawal fees, stall and request upgrades, bounty posting fees,
      colosseum house fees, hunt licences). **Lottery tickets are excluded.**
    - The percentage is a single setting, to be reviewed after the first real weeks.
    - Split equally among the frozen winning members in whole coins; leftover coins go
      out one at a time in member join order, so nothing is lost.
    - Paid from the Royal Treasury, where these fees already go. If the Treasury holds
      less, members get what is there and the shortfall is recorded; no coins are created.
    - **Weekly fee tally** (approved 2026-12-01). Today `routeCollectedFee` doesn't
      record where coins came from, so tickets can't be told apart.
      - Keep a running total for each week (Chicago week, matching the crowns) by
        source: sales tax, withdrawal fees, stall opening and upgrades, request
        upgrades, bounty posting, colosseum house fee, hunt licences, lottery tickets.
      - Record it in the same saved transaction as the fee itself, so a crash can never
        count a fee without collecting it, or the reverse.
      - The Wealth prize reads the won week's total, minus tickets. Operators can view
        the tally. Old weeks are kept for a limited history (for example 8 weeks).
      - Every caller of `routeFee` passes its source; an unknown source is refused, not
        guessed.
    - **Fix the outdated comment** (approved 2026-12-01): the `fee_policy.ts` header still
      says excess fees and lottery tickets are burned. `fee_router.ts` sends them to the
      Treasury. Correct the header text only. It changes the file's hash, so do it in
      the same rebuild as the tally, not on its own.

**Tests:**
- no player-facing "Bank Card" left (a text test); existing cards still recognised
- application cancellation on join or create
- application withdrawal and stale-consent re-checks
- base publication shown before reclaim, and a reclaimed base starting private
- team-menu busy retry
- all four award categories with ties
- hunting cache contents for 1–4 member teams match the table; owner/officer-only
  collection; placement refused outside the team base and for non-members; one id
  places at most one chest, including after a crash mid-placement
- Wealth prize: no tax on members' sales during the following week and normal tax
  after; 10% of the won week's fees excluding tickets; even split with leftovers;
  Treasury shortfall
- weekly fee tally: each fee source counted once, in the right week (including at the
  week boundary); totals match the lottery pot plus Treasury intake; survives restart;
  unknown source refused
- the glued-number text test
- legacy claim migration, including the ambiguous case
- grace timing across restarts
- reclaim by the joiner (once only) and by an officer
- a reclaim refused when both slots are full
- lapse after 24 hours, with chests no longer protected
- members refused base creation
- takeover at exactly 14 days, with and without officers
- a returning owner
- notice delivery online and offline
- expiry at exactly 7 days

**Native:** a Land Claim and Economy capture/restore for join → grace → reclaim or
lapse, plus the existing multiplayer roster checks. This shares the post-testing
native campaign with C5.

**Device checks:** the join warning wording, the grace reminder, the reclaim confirm,
and notices on a second device. Also: the Hunting Cache item's icon and name, placing
it inside and outside the team base, the chest's exact contents (potions show the
right effect), and a Wealth winner's sale showing 0 tax.

**Covered elsewhere:** moving the team menu onto the shared helper, with online status
and a player picker for invitations, is part of C1. The device acceptance scenarios
in Codex's `TEAMS_CLAIMS_REWARDS.md` also apply to C6 device checks.

## Phase C7 — Crown Auction start and reveal rules

User decisions 2026-12-01. Found during device testing: the 24-day Crown calendar can
only be started by test scripts (`configureCrownCalendar` has no in-game caller), so
`!auction` always says no auction is scheduled.

- **Admin start:** `/economy:admin` → **Start Crown Auction** → choose the first day
  (Chicago date), with a confirm screen. Shows the saved start once set; changing it
  after day 1 has opened is refused.
- **Players don't see the calendar.** Remove the "Lots & calendar" list from the
  player menu. Players see only **today's lot**, once it is announced.
- **Announcement:** when bidding opens each day (midnight Chicago), a chat and
  action-bar notice names the lot and the closing time. `!auction` shows the same lot.
- **Sneak peek, 50 coins:** a player can pay 50 coins to see the lots of the **next 3
  days**. Paying unlocks the peek for that player until the next day starts, so
  reopening it the same day costs nothing. The fee goes to the Treasury and counts in
  the weekly fee tally (C6 item 16) as its own source. Fewer than 3 days left shows
  what remains, and the price is unchanged.
- Operators keep the full calendar in the admin view.
- Tests: start refused twice or after day 1; player view never lists future lots
  without a paid peek; peek charges once per day; tally records the peek fee.
- Device checks: start the calendar, see the announcement, buy a peek, bid.

## Phase C8 — Colosseum attendant

User decision 2026-12-01. An NPC attendant stands at the Colosseum entrance; tapping it
opens the existing Colosseum menu (the same one as `!arena`, which keeps working).
- Placed with the arena by Structure Placement, at a saved spot by the entrance; it
  can't be hurt, pushed or traded with and doesn't wander.
- A respawn check puts it back if it is missing after a restart or a chunk reload,
  without ever creating a second one.
- No pit protection: outsiders may still walk into the pit (user decision); they
  already can't damage fighters.
- Tests: one attendant after placement and after restart; tapping opens the menu.
  Device check: the attendant's name and look, and tapping it on touch and controller.

## Phase C9 — Device-testing round 1 fixes (user decisions 2026-12-01)

Found on the phone (iPhone, Tailscale) on the populated 18-pack candidate.

1. **Teller: no "More services" submenu.** Put every teller action on the main teller
   screen as its own button (Deposit, Withdraw, Transfer, Collect earnings, Activate or
   replace card, Card services, Recover items, Netherite template, Close). Players
   scroll; nothing is hidden. Crown Auction moves off the teller (item 3).
2. **Simpler rules and times at the lottery and auction NPCs.** Rewrite the rules
   screens in short plain lines: what it costs, when it opens and closes (Chicago time
   with the player's own local hint where Bedrock allows), and what you win. Long policy
   text moves to one "More details" page.
3. **Crown Auction rewards are collected at the auction NPC**, not the bank teller.
   Bidding and "My rewards" live there; the teller button is removed. Rewards already
   waiting stay claimable during the move.
4. **Every listing, item and button has an icon.**
   - Comprehensive sweep: every button in every Economy menu gets a representative icon.
   - Every item icon path is checked by an automated test against the real game's
     texture list (the server copy has no images, so use a client resource export),
     including enchanted and named items. Known miss: the diamond helmet ("the miner
     one") showed no icon.
   - Items with no texture fall back to a generic icon, never a blank.
5. **Listings flicker when adding another.** Adding a second listing made the first
   disappear for a few seconds before both returned. Find the cause (likely the shelf
   display rebuild after the per-stall shelf lock) and update in place so existing
   listings never vanish.
6. **Listing details always fully shown.** The price, "per one" price and quantity must
   never be cut off or overlap. Shorten or move text to its own line rather than
   truncate it.
7. **Remove quantity deals.** Drop the Quantity offers feature from stall settings and
   listings. Existing offers end cleanly: listings keep their base price, nothing is lost.
8. **Simplify bundle packs.** One clear flow: choose items, set one price, confirm.
   Fewer screens and plain wording (exact design to review before building).
9. **Gravestone returns items immediately.** Retest 2026-12-01 in Survival: the grave
   held the items correctly, but after "Collect items" they only appeared in the phone's
   inventory a few seconds later (same symptom earlier in Creative). The server moves
   them instantly (`grave-recovery.js` `recoverGrave` → `transferItem`), so the delay is
   most likely the phone not redrawing an inventory changed while the grave form closes.
   - Fix: run the transfer one tick after the form fully closes; if the phone still
     lags, re-set the changed slots on the next tick to force an inventory refresh.
   - Device check 2026-12-01: no duplication (grave removed, exact item count).
   - **Applies to every action, not just graves** (user rule 2026-12-01): anything that
     changes a player's inventory or what they see must show on the client right away.
     - One shared helper for inventory changes made from a menu: apply after the form
       has closed (next tick), then refresh the changed slots so the phone redraws.
     - Use it everywhere items move: withdrawals, purchases, collecting earnings,
       request deliveries, listing and unlisting, restock, auction rewards, Hunting
       Cache, bounty trophies, card issue and replacement, item recovery, arena gear.
     - Shelf and stall displays update in place (see item 5), never vanish and return.
     - A unit test fails any menu action that writes inventory outside the helper.
     - Device check: each of the actions above shows the result within about a second
       on the phone.
   - The Grave pack depends on `keepinventory true` (it sets it at startup) and silently
     stops collecting items if an operator turns it off. Warn operators in chat and in
     the admin menu when it is off.
11. **No hidden text anywhere** (user rule 2026-12-01, applies to every menu, C1 and
    Part B included). On phones, long button text is cut off and only shows in full
    while the button is held or focused. Every label must be fully readable without
    holding anything.
    - Measure on the phone at default GUI scale how many characters fit on each button
      line, and set a limit for the label and its detail line.
    - Anything longer is shortened by rewording, or moves into the screen's body text,
      which scrolls. Never rely on hover, hold or scrolling text.
    - Long player, team, shop and item names wrap or appear in full on the next screen.
      This replaces the earlier "end long names with …" rule wherever the name would
      otherwise be lost.
    - A unit test fails any player-facing button label or detail over the limit.
12. **Item Requests wall freeze** (watch only): the phone froze once at the request
    board; it did not happen again on retest the same day, after server restarts.
    Reopen if it recurs. Fix depends on whether walking up (floating text and its
    custom icon) or tapping it (the menu) triggers it.

**Tests:** teller shows every action without a submenu; no Economy button without an
icon; every icon path exists in the client texture list; adding a listing never removes
another, even briefly; listing text fits at phone GUI scale; quantity offers gone with
no lost listings; grave collection is immediate.
**Device checks:** repeat each finding above on the phone.

## Phase C10 — Self-updating town map wall (user decision 2026-12-01: Option A)

The map monument's 64 maps (8 × 8) stay **unlocked**. Once a day at a quiet time
(default 05:00 Chicago, operator-adjustable), a server "surveyor" refreshes them: an
invisible test player (GameTest simulated player) holds each map in turn and visits
its area briefly, so every framed copy of that map updates.

**Step 1: feasibility spike first (no product change).** On the Docker test world,
prove that:
- a simulated player can be created from a production pack on Bedrock Dedicated
  Server 1.26.60 (in Bedrock it normally exists only inside a running GameTest, which
  may need a registered test and a test structure);
- a map it carries updates the copy in an item frame;
- the server stays within the script watchdog while loading each area.
If any of these fails, stop and report back with alternatives (players keep maps
fresh, or a web map) before building anything.

**Step 2: build, if the spike passes:**
- The surveyor visits the 64 tile centres one at a time, a few seconds each, then
  leaves. Daily, plus an operator "Refresh map now" button.
- **Kept out of everything else:** it must never get a bank card, account, team,
  weekly credit, milestone, VCMC tracking, Stalkers events or chat notices. It is
  hidden, can't be hurt or interact, and is removed if anything goes wrong.
- It skips the run (and tries next day) if the server is busy or in maintenance, and
  never runs during the evening competitive schedule.
- **Setup:** the first run creates any of the 64 maps not yet made. Mounting the maps
  in the frames stays a one-time operator step, because scripts can't place items in
  frames. The existing map commission record tracks it.
- Map copies on the wall are protected from removal (existing Central Town protection).

**Risks:** relies on Bedrock's experimental test-player feature, so a Bedrock update
can break it (a native re-test each update). The test player may appear briefly in the
player list and uses a slot (max players is 10). A few minutes of extra load daily.
**Tests:** surveyor excluded from every Economy hook; skip rules; one run at a time;
cleanup after a failure or restart. Native capture of a refreshed map; device check
that the wall shows a change made the day before.

The approved final Overworld border centre is (−64, −64). At 1,024 blocks half-width it covers block coordinates −1,088 through 959 on each axis. The eight level-one tile centres on each axis run from −960 through 832 in steps of 256. Confirm the active final world uses this geometry before commissioning.

### Live player dots and published base names (approved December 2)

Show a moving dot for each online player within the mapped Overworld area. Update dots independently of the daily terrain survey. Remove the dot when its player leaves the area, changes dimension or disconnects. Exclude the surveyor.

Show **one name per published base** at its location. Use the individual owner’s display name for a solo base and the team’s display name for a team base. Key the label by the stable base ID so a base crossing frame edges still has one label. Two distinct bases owned by the same team each get one label. Read current ownership and publication from Land Claim. Update the existing label after a rename or ownership change, and remove it if the base becomes private or is deleted.

Check the overlay against the commissioned wall’s rotation and native map centres. During the final two-player session, have one player watch the wall while the other walks across a tile boundary. Verify dot movement, one readable name per base and removal of stale markers on phone and tablet.

## Order after device testing

1. Fix anything device testing finds in the candidate.
2. C4 review follow-ups and small audit leftovers. Cheap, and they batch into one rebuild.
3. Decide on narrower native records (§ Deferred) before the large menu work.
4. C1 menu migration, then C2 profiles and C3 "Ready to collect" / "Start here".
5. C5 self-serve stalls and C6 team and land rules. These can run before or alongside C1 if you prefer, since they touch different files; all of them change Economy, so their native re-runs can share one campaign.
6. Land Claim preview and directory, then Part B (custom UI) after C1.

Every step that changes Economy or vendor code re-stales native evidence. Group
changes so each native campaign covers as much as possible.

## Deferred (logged 2026-11-30, user decision)

**Narrower native test records.** Today a native test record pins every file its test
bundle imports (the bank-setup record pins about 135), including presentation-only menu
files. Any menu wording or layout change therefore invalidates server-side native
evidence and forces a re-run. When the player-facing menu migration (about 97 screens)
and Part B start, tie native records to the code the tests exercise: core logic,
runtime, storage, protection, and anything touching money or items. Pure menu
presentation files are left to the unit tests. This slightly loosens the native
guarantee, so it needs the user's approval when it's proposed.

Considered and dropped as over-complication for now: gates that block release
packaging only, a standing per-machine budget cap, and a single scenario-based native
runner. Tests that click by button id instead of position will come naturally with the
menu migration.

## Risks

- **Vendor patches vs upstream updates.** Keep patches small and documented in the
  compatibility build so future upstream versions can be re-applied.
- **Notice queue changes.** These touch timing-sensitive arena countdown and death
  flows. Rerun the arena/grave native checks after any change there.
- **Visual judgment.** Some of it needs real screens. Distinguish user-observed results
  from automated ones in every report.
- **VCMC can't be changed.** Any clutter it causes can only be worked around in the
  other packs. Its menus will keep their own look next to our custom ones; the user
  accepted this.
- **Helper migration (Part A).** Moving every menu onto the shared helper touches many
  files. Change presentation only, and rely on the existing flow tests plus the A3
  regression list to prove behaviour is unchanged.
- **JSON UI breaks with Bedrock updates (Part B).** Mojang changes the vanilla UI files
  the custom layouts depend on. Pin the verified client version in `STYLE.md`,
  recheck the spike forms after every Bedrock update, and use the kill switch until
  they're fixed.
- **Collision with VCMC/Advancements (Part B).** All three packs customise the same
  screen. The A1 coexistence map and the B4 spike must prove coexistence before any
  wider build.
- **Controller and PC are unverified until the user can test them.** Custom layouts
  carry more focus/navigation risk than stock forms. Until those checklists pass, keep
  the kill switch ready and report controller/PC as open.
- **Size.** Part B is the largest part of this plan, several times the effort of
  Part A. It's design-heavy, with mockup and screenshot rounds.

## Reporting

Update `CODEX_HANDOFF.md` at each phase boundary. Final report for each part lists
changed files per add-on, tests run with results, device checks done versus open,
and any defects deliberately left.
