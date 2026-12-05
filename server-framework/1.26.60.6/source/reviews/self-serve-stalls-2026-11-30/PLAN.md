# Self-serve stalls · plan

**Status, December 1:** implemented in local candidate source. The picker, fee, race, recovery, legacy storefront and foreclosure checks have local automated coverage. Current-source native capture/restore and member-device acceptance remain pending. The existing town is running its earlier build.
**Scope:** Economy only, 1.26.60.6 source. No change to the bank template, the 40 positions, the upstairs bays, prices or Land Claim.

## 1. Objective

Players open their own stall in the bank instead of an operator pre-building all 40.

- Empty positions stay bare floor, so the bank only fills as shops actually open.
- A player chooses the position in the room. The server builds the counter and shelf, so placement is always exact and protection never opens.
- Nobody is charged unless the stall is actually built.
- Nothing new is permanently visible in the bank. Selection aids appear only for the player who is choosing.

## 2. How it plays

1. **At a teller,** the player picks **Open a stall**. There is no naming step: the shop is named after the player's gamertag, and they can rename it later through the existing Stall settings → Rename. Existing claim rules and the 10-coin fee apply. Nothing is charged yet.
2. **Selection mode, 2 minutes, visible to that player only:**
   - **Particles** shimmer on every open position, refreshed once a second.
   - **Labels** float at head height over open positions within about 12 blocks, and are added or removed as the player walks:
     > **23**
     > Island A
   - **Action bar:**
     > Choose your stall · stand on a glowing spot and crouch · 1:52 left
3. **Choose:** the player stands where the counter will go and crouches. That spot's label changes to:
   > **Stall 23**
   > Crouch to choose

   Crouching opens the confirm screen:
   > Open your stall here? · **Stall 23 · Island A**
   > Fee: 10 coins · Balance after: 240
   > [ Open stall for 10 coins ] [ Pick another ] [ Cancel ]
4. **Step off:** after confirming, the spot is held for that player and shown as taken to other buyers. The label reads **Step off to build**, and the action bar shows a 30-second countdown.
5. **Build:** as soon as the counter and shelf cells are empty, the server re-checks everything, charges 10 coins, places the counter with a birch shelf on top facing the aisle, and plays a short sound and sparkle. The shop name then appears above the shelf, as for stalls today.
6. **Cancel or time out:** walking away, closing the form, disconnecting, a 2-minute selection timeout or a 30-second step-off timeout all end it with nothing charged and nothing placed.
7. **Release:** abandon and foreclose work as today, including recalling shelf items first. Afterwards the server unlinks the position and removes the counter and shelf, and the spot becomes available again.

**Finding a free stall without new clutter:** the existing Market Directory wall gains one line, "N stalls available · open one at a teller". No permanent floating labels are added.

## 3. Numbering and identity

- **Position numbers** follow `STOREFRONT_OFFSETS` order:

  | Numbers | Area |
  |---|---|
  | 1–10 | Left wall |
  | 11–20 | Right wall |
  | 21–30 | Island A |
  | 31–40 | Island B |

  The labels, confirm screen and menus all use "Stall N · Area".
- **Shop name and owner:** the shop name starts as the owner's gamertag and can be renamed freely. The owner never changes with a rename. Every operator and admin view of a stall (admin menu, foreclose, diagnostics, audit log) shows both the shop name and the owner's current gamertag, for example "Diamond Emporium — owner Steve2443". If a player changes their Xbox gamertag, the owner name in those views updates the next time they join.
- **Shop identity** stays with the numbered upstairs bay and its `stallId`, unchanged. On build, the server links the chosen position to the lowest-numbered free bay using the existing `bindStorefront`. Storage, coins and listings never move with the position.

## 4. Build sequence and crash safety

| Step | Action | Failure or crash outcome |
|---|---|---|
| 1 | Re-check: not in maintenance, gateway ready, player valid and in the cell's neighbourhood, balance ≥ fee, claim rules, position free and `inspectStorefrontSlot(…, placed=false)` passes, both cells empty of entities and items | Abort, nothing charged |
| 2 | Save a durable placing note (world DP: slot, bay, account, nonce, phase) | Before any world change |
| 3 | Place `economy:market_stall`, then `minecraft:birch_shelf` with `cardinal_direction` = slot facing, then read both back | Recovery removes only blocks matching the note, no charge |
| 4 | `bindStorefront` (existing revision check handles simultaneous claims) | Recovery removes blocks; loser of a race gets "That spot was just taken" |
| 5 | `engine.claimStall` charges the fee and creates the shop | On failure: unbind, remove blocks, no charge |
| 6 | `requestBankProtection` refresh, labels and wall update, clear the note | Retry on next start; stall is already valid |

On startup, an unfinished placing note is resolved before stall menus open. Blocks are removed only if they still match exactly what the note placed. The step-off hold itself is in memory only; a restart during the hold drops it with no charge and no placement to recover.

## 5. Files

| File | Change |
|---|---|
| `src/runtime/storefronts.ts` | Add `unbindStorefront` with the same revision and canRelink rules, and a helper to list free positions |
| `src/runtime/stall_placement.ts` (new) | Placing note, the build sequence, recovery and release-time removal |
| `src/gameplay/stall_selection.ts` (new) | Per-player selection state, particles, labels, crouch detection, step-off wait and timeouts |
| `src/gameplay/bank_teller*.ts` / teller menu | "Open a stall" entry |
| `src/gameplay/stall_ui.ts`, `src/gameplay/admin_ui.ts` | After successful abandon or foreclose, call release-time removal. Admin stall views show the shop name with the owner's current gamertag. |
| `src/core/engine.ts` (claim) | Default shop name = gamertag; no naming prompt in the self-serve path |
| `src/gameplay/bank_wall_screens.ts` | Market Directory "N stalls available" line |
| `src/runtime/platform.ts` | Wiring and startup recovery |
| `economy_rp/texts/en_US.lang` | Only if any new strings need entries |
| Tests: `tests/core`, `tests/gameplay`, `tests/runtime` | See §8 |

The operator Link Counter & Shelf flow stays as the repair and legacy path. Operator-placed stalls keep working unchanged.

## 6. Performance bounds

- **Idle cost:** no work unless someone is in selection mode.
- **Selection tick:** every 4 ticks, over active selectors only. Particles once a second per open position, for that player only (at most 40 calls per second per selector).
- **Labels:** about 12 per player at most, using the `TextPrimitive` and `visibleTo` setup already used by the bank wall screens.
- **Concurrency:** no cap on how many players can be choosing at once (user decision). Cost grows with each selector (particles plus at most 12 labels), which stays small even with 20 players choosing together. Two players confirming the same spot are settled by the existing linking check.
- **Entity checks:** the empty-cell check runs only while a confirmed hold is waiting for the player to step off.

## 7. Risks and checks

- **Particle visibility varies by device and graphics settings.** Labels and the action bar carry the instructions anyway. Device check.
- **Labels may render through walls.** Acceptable either way here. Device check.
- **Players may stand in the aisle instead of the counter cell.** The action bar says "stand on the glowing spot". A device check confirms it reads clearly.
- **A second player steps in during step-off.** The build waits; the timeout cancels without charge.
- **A stall is released with shelf items present.** The existing recall-before-release rule stays mandatory, and removal runs only after the release succeeds.
- **The placing note could remove the wrong blocks.** Removal requires an exact block-type and position match against the note.
- **Shared transfer queue:** placement does not use the shelf transfer queue. The first listing draw after build goes through the existing per-stall shelf lock.

## 8. Tests and acceptance

**Offline:**
- selection state machine, including timeouts, cancel and disconnect, with many simultaneous selectors
- default gamertag shop name, rename, and owner gamertag shown in every admin view after a rename
- each crash point in §4, with recovery and no charge
- a two-player race for one spot
- abandon and foreclose removal
- the operator-path regression
- performance bounds
- Market Directory text

Strict TS, core, runtime, bank, gameplay, compatibility and packaging all pass.

**Native:**
- a new self-serve capture and stopped restore: claim, crash between place and charge, recovery, release, re-claim
- refreshed bank-setup, market and shelf captures and restores, since these files are pinned by their evidence
- needs a new native budget grant (the current campaign has 3 attempts left)

**Device checklist rows:**
- glow and label readability on phone, tablet, PC and controller
- crouch to choose
- step-off wording
- the confirm screen
- the Market Directory line

**Acceptance criteria:**
- No player is ever charged without a built, linked stall.
- No stall block is ever placed in an occupied cell.
- Only the buyer sees the selection aids.
- Released positions return to bare floor.

## 9. Not in this plan

- A 2-D map menu of the bank floor. Kept as an option if the glow proves hard to read; it would use Economy font symbols, not a `server_form.json` override.
- Player-placed stall blocks.
- Moving an existing stall to another position.
- Fee changes.

## 10. Decisions (user, 2026-11-30)

1. **Approved:** players pick any free position.
2. **Approved:** the 1–40 position numbering in §3. Amended: the shop is named after the owner's gamertag with no naming step, it can be renamed, and operator/admin views always show the owner's gamertag.
3. **Approved:** the Market Directory wall gains the line "N stalls available · open one at a teller" (§2). It updates with the wall's existing per-screen redraw, and when all 40 are taken it reads "All stalls taken".
4. **Approved with change:** 2-minute selection and 30-second step-off, with **no** cap on simultaneous selectors.
5. **Approved in principle:** a native budget for §8 once device testing is done. The exact runs and seconds still need approval at that point.

Implementation must not start until device testing is complete and the user says to begin.
