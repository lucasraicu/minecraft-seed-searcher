# House style — menus, messages and notices

Applies to every menu and message in Economy and in the patched vendor packs
(Gravestones, Land Claim, Advancements, World Border, Stalkers). VCMC keeps its own
look. Pinned client: Bedrock 1.26.60.6.

Don't hand-build menus. Use the shared helpers, which apply everything below:

| Where | Menus | Action bar |
|---|---|---|
| Economy | `src/gameplay/ui/menu.ts` | `src/runtime/hud_notice.ts` |
| Vendor packs | copy of `compatibility/shared/menu-style.js` | copy of `compatibility/shared/hud-notice-client.js` |

Vendor copies must be byte-identical to the `shared/` originals; the compatibility
tests fail otherwise.

## Menus

**Titles.** `Area · Screen`, for example `Gravestone · Recover` or `Bank · Confirm transfer`.
Plain text with no colour codes, at most 32 characters. Part B's custom UI routes on titles.

**Body.** At most 2–3 short lines. Facts the player needs now, not instructions they
already know. Long lists go on their own "View …" screen.

**Buttons, top to bottom:**
1. **Primary action**, the thing most players came to do (`Collect items`, `Buy`).
2. **Secondary actions**, in a sensible order.
3. **Destructive actions**, never first. Red, and labelled with the consequence
   (`Discard 12 items`, `Remove member`), never `Delete` or `OK`.
4. **Previous page / Next page**, only when they apply.
5. **Back** on sub-screens, **Close** on top-level menus. Always last, always worded
   the same way.

Labels: at most 28 characters per line. One optional muted second line for detail
(`12 coins · 3 left`). Item buttons use the item's icon when it is supported. The approved generic paper icon covers unknown art. Preserve the full item name and detail in the body whenever a button label is shortened.

**Lists.** More than 8 rows → pages of 8, with `Page 2 of 5` under the body.

**Confirm screens.** Before anything that costs money, gives something away or
can't be undone:
- Title `Area · Confirm …`.
- Body states what, to whom, how much, and the balance or result after.
- Confirm button says exactly what happens (`Send 50 coins`, `Give claim to Alex`).
- Second button is `Cancel`. Closing the window also cancels.
- Recheck the state after confirmation (balances, membership, item still present). If
  it changed, say so and do nothing.

**Names.** Show item names, never raw IDs (`Iron Ingot`, not `minecraft:iron_ingot`).
Use the item's custom name when it has one. Strip `§` codes from anything players can
type (names, item names, sign text), and shorten long ones with `…`.

## Colours

| Meaning | Code | Use |
|---|---|---|
| Success | `§a` green | Done, received, allowed |
| Warning | `§6` gold | Check this, about to expire, partial |
| Error | `§c` red | Failed, denied, destructive buttons |
| Money and values | `§e` yellow | Coin amounts, counts, prices |
| Muted | `§7` light grey | Detail lines, page numbers |
| Text | `§f` white | Default |

- Never use `§0`, `§1` or `§8`: they're unreadable on the form background.
- Every coloured run ends with `§r` (`tone()` does this), so colour can't leak into the
  next sentence. Land Claim's "Published" line is the known example.
- Colour carries meaning, so don't use it for decoration.

## Wording

- Input-neutral: "Use the teller", "Open the board". Never "Tap", "Click",
  "Right-click", or button names like "Press A".
- Say what happened and what to do next: "Not enough coins: you have 40, this costs 50."
- Errors give the reason: "You're not a member of this claim," not "Action failed."
- Bare `/admin` and `/menu` collide between packs. Always write the qualified
  command: `/ba:admin`, `/vcmc:menu`, `/vcmc:admin`.

## Messages: which channel

| Channel | Use for | Examples |
|---|---|---|
| Title / subtitle | Rare, important moments only | You died (grave placed), advancement, arena start and result |
| Action bar | Short live status, arbitrated (below) | Arena countdown, border warning, protection denial, grave directions, balance |
| Chat | Receipts and anything worth re-reading | Purchase, sale, transfer, reward, request fulfilled |
| Sound | Confirm, error, arrival only | Purchase complete, denied, grave key ping. Never on a timer |

## Action bar arbitration

The action bar shows one message. Every pack announces its writes on the
`economy:hud_notice` script event and keeps the same lease table.

| Priority | For | Examples |
|---|---|---|
| `critical` | Act now | Arena countdown, border damage, combat denial |
| `event` (default) | Something just happened | Protection denial, grave created, sale complete, scare |
| `direction` | Standing guidance | Grave-key directions, "Entering Central Bank" |
| routine | Background status | Economy wealth HUD (shows only when no lease is active) |

- A write takes the bar only if no lease is active or its priority is at least the
  active one. At equal priority, the newest wins. This applies within a pack too.
- Clear the bar only while you still own it (`clearHudNotice()`). Never write `''` on a
  timer.
- Repeating messages (grave key) use `direction` and must not renew themselves past an
  `event` or `critical` notice.
- Leases last at most 100 ticks (5 s). Longer messages refresh.
- Protocol: `{player, ticks, priority?, source?}` to reserve, `{player, release: true,
  source}` to release. Payloads without a priority count as `event`, so VCMC and older
  packs keep working unchanged.

## Not sellable

Players can't list items from the `effect99:` namespace (graves, grave key, admin key),
`ba:` (advancements book) or `economy:` (server card, bounty compass, tools). Enforced in
`core/listing_policy.ts` through the production inventory adapter, so every listing
path rejects them with a plain reason.

## Device checks still open

These can't be verified without a client and belong on `CLIENT_CHECKLIST.md`:
- MessageFormData button placement (which of `button1` / `button2` appears first) on
  touch, mouse and controller.
- Icons: block textures shown at button size (grass, leaves and wool are tinted or
  coloured in-world but may look flat).
- 28-character label limit on the narrowest phone at the largest GUI scale.
