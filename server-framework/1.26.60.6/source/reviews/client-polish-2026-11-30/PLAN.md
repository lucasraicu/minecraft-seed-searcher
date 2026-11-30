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
