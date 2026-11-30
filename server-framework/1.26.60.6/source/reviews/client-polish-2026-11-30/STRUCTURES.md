# Phase A4 — structures and signs (source review)

Read-only review of the 17 shipped Economy structures (the generated bank plus the
civic and decoration structures) and the floating labels drawn by scripts. Evidence:
[structures.json](structures.json), produced by `audit_structures.py`. No structure
or world was changed. Items marked **Proposed** need the user's approval before
anyone edits a structure.

Pixel readability, line of sight and tap reach can't be proven from files. The
phone/tablet screenshot list in FINDINGS.md still applies.

## Findings

| # | Where | What a player meets | Severity | Proposed change |
|---|---|---|---|---|
| 1 | Bank, former ATM/Tickets wall: signs at (4,3,15) "ATM", (7,3,15) "Tickets", (9,3,11) "ATM&Tickets machine", plus (12,3,28) and (22,3,28) "ATM" | Signs point at machines that no longer exist. That wall is now the Special Requests screen; there is no ATM. | Confusing | **Done (user decision: remove):** signs removed. On banks with the wall screens installed, the wall positions already hold screen tiles, which are kept. |
| 2 | Bank upstairs office: (16,15,15) "CEO / Mr. steve2443" | A real-looking player name on a public sign. | Cosmetic, privacy | **Done (user decision: remove):** sign removed. |
| 3 | Nether Portal Hub: (19,4,4) | A blank sign at head height near the entrance. | Cosmetic | **Done (user decision: remove):** sign removed. |
| 4 | Bank seating rows (about 50 signs at y=1 and y=13) | Blank signs used as chair armrests. | None | Keep. This is a normal decoration. |
| 5 | Teller signs "Teller 1–5" (y=4 above the counter) | Clear, short, consistent. | None | Keep. |
| 6 | Bounty Board monument | Lectern at standing height (1 above floor); 8 display frames at 2 and 4. The floating label sits 2.2 above the lectern at scale 0.55, now max 5 lines with "Use the board for details". | Pending screenshot | Check the label from the approach on a phone. If unreadable, raise the scale to 0.7 and drop to 3 lines (title, top target, call to action). |
| 7 | World Map Monument | 64 frames in 8 rows, 1–8 blocks above the floor. The top rows are out of reach, which is fine for a display. | None | Keep. Inspection uses the operator map tools. |
| 8 | Bank wall screens | Market and Wealth panels: scale 1. The Special Requests panel (6×2) shows 4 lines at scale 0.55 with line gap 1 in a 2-block-high panel. | Pending screenshot | If the requests text clips or crowds, drop the "open requests" count line or reduce the line gap. The text change goes in `bank_wall_screens.ts`; no structure edit needed. |
| 9 | Shelf and stall labels | Scale 0.55, 1.15 above the shelf; say "Sold out" when empty. | None | Keep. |
| 10 | Arena (3 levers at floor height), gazebo, fountain, lamp posts | No signs; levers and buttons are decorative or operator fixtures. | None | Keep. |

The raw `economy_bp/structures/bank.mcstructure` carries trailing bytes after its root
compound; packaging uses the generated `generated/bank.mcstructure`, which parses
cleanly. Not a player issue; recorded for whoever edits the template.

## Wording on structures

No sign in any shipped structure uses touch- or mouse-only wording ("tap", "click").
Floating labels were made input-neutral in Phase A3 ("Use the screen…", "Use the
board for details").

## How the sign fixes were applied

The user first approved relabelling, then decided to remove the signs instead.
Implemented in `src/runtime/structure_signs.ts`. No structure file changed, so the bank
template hash, its source pin and civic placement records are untouched.

- **Bank:** `refreshDisplays()` removes the six listed signs when the placed bank
  matches the active template. A newly placed bank still arrives with them and loses
  them on its first refresh.
- **Nether hub:** removes the hub sign once per zone when a player comes near, only if
  it is the zone's single wall sign and still shows the shipped (blank) text.
- **Guard:** a block is removed only while it is a sign with a known text. Screen
  tiles, other blocks and rewritten signs are kept, and so are the "Teller 1–5" and
  chair-armrest signs. Covered by `tests/gameplay/structure_signs_test.ts`.
