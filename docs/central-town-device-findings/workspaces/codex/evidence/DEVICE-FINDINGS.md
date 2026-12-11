# Central Town device findings

Owner findings from the two-device previews (runs 332–334), with the owner's decisions. Every open entry goes into the single next build (see **Build plan**). The current 16-pack candidate (`e43a9186…`) is frozen as an archive and receives no further changes. Where an entry describes how the code works today, that is the current behavior to be changed, not a rule to keep.

## December 4, 2026 · Preview run 332

- **Overlapping stall labels.** While choosing a stall, the regular in-world stall text overlaps a second label that shows Stall # and Island #. Keep the regular stall text as the single visible in-world label.
- **Occupied stall color.** Make the regular text on occupied stalls yellow so players can identify which stalls are in use while walking around.

- **Fighting pit text clips on screen.** Shorten the countdown subtitle to “Combat is protected until the countdown ends.” Keep the current text size. Check the fit on a phone during the next build's device session.

## December 4, 2026 · Preview run 333

- **Entrance checkpoint in every Colosseum mode.** Remove the entrance-checkpoint prerequisite from the start flow in all modes. Remove only the physical tap. Keep the native protection step between the Economy and Gravestone packs (ARM/ACTIVATE/FINISH), which the FFA practice start still runs after its confirm form.
- **Shared Colosseum start flow.** Use the simpler FFA practice start as the reference for every Colosseum mode.
  - **Ranked 1v1 and 2v2 (owner-approved):** replace the physical checkpoint tap with a **Ready** form (for example "Ready? Stake: 50 coins") shown to each player. Keep the rest of the current flow: stakes reserved first, the native protection step, then the countdown.
    - Wait for **all** players to confirm, not just the first.
    - Closing the form or pressing Back shows the Ready form again until the deadline. An explicit **Leave match** button means not ready. (Proposed default; confirm when approving the plan.)
    - Any decline, timeout, leaving the Colosseum area or disconnect cancels the match for everyone and refunds every reserved stake. No Elo change for a cancelled match.
  - **Automatic start and entry (owner-approved), all modes:** when the lobby fills, or the lobby host uses **Start now** where that is allowed, the server starts the match by itself. Ready forms go to every player, and once all confirm, the server teleports them inside the Colosseum to their starting positions and begins the countdown. Players do not walk in or tap anything.
    - The protection step sets each player's return point to the configured Colosseum entrance, not the player's own position, so teleporting players in does not break it.
    - Only players inside the Colosseum's public area and not combat-tagged can confirm Ready, so the auto-teleport cannot be used to escape a wilderness fight. Otherwise the form says to come to the Colosseum entrance.
    - The native admission code (`arena_checkpoint.ts`) currently requires proximity to the checkpoint block even for FFA practice. Change that check to the approved Ready area, and re-check every player immediately before teleporting.
    - A cancellation refunds every reserved stake exactly once.
    - Keep the Colosseum entrance return point separate from the player's saved personal spawn.
  - **Tests:** re-run the competitive capture and restore checks that certified stakes, refunds, Elo and payouts. Add offline cases for: all ready, one declines, one times out, one disconnects, one leaves the area, a full lobby auto-starting and a host Start now. In each, check stakes are either all settled or all refunded and that players end up inside the Colosseum only when the match starts.
- **Countdown boundary.** Once players agree to start and the countdown begins, keep the participants inside the Colosseum through the countdown.
  - Owner decision: keep it consistent with the match. Pull anyone who leaves the Colosseum back inside during the countdown, the same way players are pulled back during the match. Do not freeze players.
- **Gravestone recovery is delayed.** After ExultantSiren died inside the Colosseum, using the gravestone returned the items after approximately 30 seconds, according to the owner. The owner confirmed the delay was measured from when ExultantSiren hit or used the grave. The owner also saw delays with gravestones outside the Colosseum, so this is not arena-only.
  - Not yet diagnosed. The run 333 server log records no grave or arena-recovery events, so it cannot show the cause. The Grave pack's recovery menu has no 30-second timer of its own.
  - Suspects to check: the arena-death path that holds the grave until the match's FINISH step, and Economy's 30-second respawn shield (the same length as the reported delay).
  - Next step: first try to reproduce the delay offline. If that does not identify the cause, the owner approves one narrow diagnostic native run, before the combined build, with grave-recovery logging enabled. It covers a wilderness death and a Colosseum death, each followed by hitting or using the grave. Then fix.
  - Diagnostic on December 4: offline traces passed nine scenarios. Private attempts 339 and 340 recorded no player join. The owner asked to reopen on the Tailscale hostname, and joined attempt 341 on port 19145. The native use at overworld `(113, 4, 25)` found an owned grave and requested the form after 1 ms. Collect arrived 3,419 ms after input and both items were read back in their destination slots 54 ms after Collect. The shield still had about 5.9 seconds remaining at readback. The saved grave predates this instrumented session, so its death origin is unknown.
  - The owner reported that the items appeared on their device about **5–15 seconds after pressing Collect** for this recovery. The server trace measures the committed inventory slots. Client packet delivery and device rendering were unobserved. The visible delay and the fresh Colosseum recovery remain open. [Stopped attempt and trace](../../device-findings-successor/grave-delay/disposable/grave-timings-reopened.json)
  - Successor device evidence from the fresh wilderness grave in attempt 372 (build `c1e07482…`, near `108, 4, -21`). The form shows **145 items in four stacks** and is still open at **00:41.00**. The recovery confirmation appears by **00:41.25** during the close animation. No recovered stack is visible in the sampled hotbar frames through **01:21.50**, about 40 seconds after the confirmation. The recording does not establish when the items appeared in the full inventory, which may contain the destination slots. The owner reported several seconds before the items appeared. There is no slot readback for this attempt. Keep the cause open and keep this video distinct from the two-item, 54 ms server readback from attempt 341. Recording SHA-256 `15767bbcd93d020eb036a5b4711743eaf5123fcffa4188688e50ed8091000bba`. [Wilderness screen recording](/Users/lraicu/Downloads/minecraft-footage.mp4)
- **Colosseum Attendant layout.** Move **Rules** to the first button and shift the remaining buttons down. Keep the personal Glory Elo, record, and balance summary. Remove the explanatory text between that summary and the buttons.
- **Glory Standings NPC.** Add a second NPC on the right side of the Colosseum entrance, named **Glory Standings** in red. Show the player's Glory Elo and record, then provide the same standings content as the existing **Glory Standings** button. Remove that button from the Colosseum Attendant.
- **Color throughout menus.** Add color across menus and messages in general, so screens do not read as plain white or a blob of white text. Use a consistent scheme for headings, labels, key values and accents. Apply it through one shared formatting helper based on STYLE.md rather than hand-written color codes on each screen.
- **Public diamond transactions.** Announce the player and exact diamond amount in town chat after a successful diamond deposit of 10 or more diamonds. Do not announce withdrawals or smaller deposits, so town chat does not reveal who is carrying diamonds on a server with bounties.
- **Public stall changes.** Announce the player opening a stall or upgrading one after the action completes.

## December 4, 2026 · Preview run 334

- **VCMC setup in the Rules Guide.** Add a clear, specific walkthrough immediately after **Getting Started**. Include the exact steps a player takes to set up voice chat through VCMC. Owner-approved text:
  > **Set up voice chat (VCMC)**
  > 1. **Get the app.** Install *VCMC – Voice Chat for Minecraft* on Android, iOS or Windows. On Xbox, PlayStation or Switch, run it on your phone or PC next to you instead.
  > 2. **Sign in.** Open VCMC, enter your exact Bedrock gamertag, then go to **Server → Join a Server**. Copy the `/vcmc:verify "code"` command it shows.
  > 3. **Link in-game.** Join the server, paste that command into chat and send it. A mic icon appears in the app for mute, deafen and volume.
  >
  > You only need to do this once. After that, just have VCMC open when you join.

  Before shipping, confirm that the **Server → Join a Server** labels match the current VCMC app.
- **Page-flipping Rules Guide.** Make Rules Guide chapters read like a flippable book, inside the existing menus. Apply this to the Rules Guide only, not to other menus.
  - Each chapter opens on page 1 with a page counter (for example "2 / 4") and **◀ Previous**, **Next ▶** and **Contents** buttons. Use short pages instead of long text blocks.
  - Do not hand out real written books: scripts cannot open a book screen, extra book items would reintroduce duplicates and clutter, and books cannot show live values.
  - Contained change in `src/gameplay/rules_guide_ui.ts`.
- **Voice chat chapter merges the VCMC player guide.** Build the Rules Guide voice chat chapter (placed after **Getting Started**) as paged content:
  1. Setting up voice chat: the owner-approved three steps above.
  2. Voice commands: `/vcmc:menu`, `/vcmc:m` to mute, `/vcmc:d` to deafen.
  3. Voice groups: `/vcmc:groups` and `/vcmc:groups-settings`.
  4. Help: `/vcmc:book` for VCMC's own guide; the VCMC documentation for everything else.
  - **Players only.** VCMC's admin pages (moderation, megaphone, voice effects) belong in the operator guide, not the player Rules Guide.
  - **Our own words.** Rewrite the content rather than copying VCMC's text exactly, with a "Voice chat by VCMC (Naru)" credit.
  - **Version.** Note in the source that these commands match VCMC v2.2.4. If VCMC changes command names in an update, update this chapter by hand.
  - **Fits the book switch.** With VCMC's starter book turned off, this chapter is the one place players learn voice chat, and `/vcmc:book` remains a fallback.
- **VCMC command book after `/vcmc:verify`.** Players receive a flippable VCMC command book after verifying. Stop issuing it without modifying the VCMC packs.
  - VCMC Server v2.2.4 (pinned in the release stack) has a built-in switch: the operator-only Global Settings toggle **Give command books to new players**. It is on by default and saved in the world (`vcmc:starter_books`).
  - When on, VCMC gives each player the book once after verifying, then tags them `vcmc:starter_book`. When off, nobody gets one.
  - Turning it off does not affect voice or verification. The book is a plain written book, separate from the code that talks to the VCMC service.
  - Fix: one operator action, no code change. Do not edit the VCMC packs: they are pinned to exact bytes, and edits could be lost on VCMC updates.
  - Limits:
    - Anyone can still ask for a book with `/vcmc:book` (open to every player, 30-second cooldown). The switch does not disable it, and blocking it would mean modifying VCMC.
    - Books already given stay. The VCMC book is an ordinary book, not one of the four locked items, so players can drop or store it.
  - Launch step: turn the toggle off on the world that will actually launch. A setting changed on a disposable test copy does not carry over.
- **Protected-item text overlaps the currency HUD.** Selecting a protected item can put the native tooltip over the balance line or grave directions.
  - The first December 5 proposal was to extend the **3-second** hide in build `c1e07482…` to **10 seconds** for Server Card, Book of Advancements, Grave Key and Rules Guide. The owner later chose vertical stacking and dropped the timer proposal.
  - At **00:32.00** of the wilderness recording, the Coins | Pending | Streak line visibly overlaps the Rules Guide text. [Wilderness screen recording](/Users/lraicu/Downloads/minecraft-footage.mp4)
  - Later mobile screenshots show the Rules Guide and Grave Key tooltips overlapping the routine HUD. The visible **Block distance** text is a separate Gravestones action-bar message that refreshes every second while the key is selected.
  - Latest owner preference is **vertical stacking**, superseding the proposed 10-second hide. Keep Minecraft's selected-item tooltip closest to the hotbar. Place a shared HUD above it with the grave directions when relevant and the **Coins | Pending | Kill Streak** line in separate rows. Keep urgent warnings readable. Check compatibility with the installed HUD resource packs, then verify all four protected items, rapid switching, and the longest Grave Key text at phone GUI scales.
  - On switching from the Grave Key to the Rules Guide, clear the grave directions immediately. The Rules Guide view has two rows above its **Use Item** button, the balance line and the book tooltip. The owner's Rules Guide screenshot shows the previous key's grave coordinates and distance lingering after the switch.
  - The owner approved the mockup's shorter tooltip wording. Show each protected item's name above the same single line, **Can’t Drop • Kept on death**, for Server Card, Book of Advancements, Grave Key, and Rules Guide. Keep vertical stacking as the preferred layout, subject to validation with the full Bedrock resource-pack stack on the device.
- **Kill streak on the currency HUD.** Add another vertical-bar section to the right of Pending on the coins and pending balance display, showing the player's current kill streak (`currentStreak` from the combat profile).
  - It follows the same stacked HUD layout as the rest of the line when a protected item is selected.
  - December 5 owner follow-up: rename the HUD label from **Streak** to **Kill Streak**. The line should read **Coins | Pending | Kill Streak**, with each value shown beside its label.
  - Check that the wider line still fits on a phone screen without clipping.
- **Duplicate Rules Guides.** The owner observed two Rules Guides on ExultantSiren92. Server logs show no duplicate issuance at join. Both players received a second guide mid-session in run 333 (01:47 and 01:48, minutes after spawning).
  - **Cause (confirmed in source, matches the owner's observation):** the Rules Guide goes into the gravestone on death.
    - The Grave pack keeps its own list of items that stay with the player (`portableItems` in `server-addons/compatibility/vendor/grave/scripts/grave.js`, line 164): Grave Key, Server Card, Book of Advancements and Bounty Compass. `economy:rules_guide` is missing.
    - On death the guide moves into the grave. On respawn, Economy sees it missing and issues a new one. Recovering the grave returns the original, so the player ends up with two.
    - This matches run 333: ExultantSiren92 died in the Colosseum, and a new guide was issued mid-session at 01:48.
  - **Requirement:** none of the four protected items (Server Card, Book of Advancements, Grave Key, Rules Guide) may ever go into a gravestone. Add `economy:rules_guide` to the Grave pack's list, which also covers the combat-log grave path, and keep the two packs' lists in sync. Add a test that a death with all four items leaves all four with the player and none in the grave.
  - Secondary possible cause: the protected-item scan in `src/gameplay/portable_items.ts` checks only the 36 inventory slots and the offhand, and runs on every inventory change. A guide held on the cursor in the inventory screen is not seen, so a new copy could be issued.
  - Owner-approved fix:
    - **Issue once per player.** Issue each of the four protected items to a player once. Record the issuance only after the item is in a slot and reads back with its lock and keep-on-death protection. A full inventory still receives the item later. Refuse and log any later attempt to issue the same item again.
    - **Count the cursor item** (`minecraft:cursor_inventory`) as present, so the scan does not misread a held item as missing.
    - **Operator-only reissue command.** It clears one player's record for one item so the next scan issues it again. Log every use. Change the Rules Guide's item-recovery text to tell players to ask an operator.
    - **Crash recovery:** if the scan finds a protected item already in the inventory with no issuance record, it writes the record instead of issuing again. This covers a restart between delivering the item and saving the record. It is not a migration step.
    - No migration of existing holders (the server has not been rolled out). No duplicate cleanup at join and no inventory sweep at the evening Daily Lottery and Crown Auction cutoff.
  - Tests:
    - Offline: picking up a guide does not reissue it; a full inventory still gets the item later; operator reissue works once and is logged. Add a cursor to the mock player.
    - Interruption: stop between inventory delivery and saving the issuance record, then restart. The player must end up with exactly one copy and a saved record, never a duplicate and never no item.
    - Device: pick up the Rules Guide in the inventory screen, hold it, put it back (also try the crafting grid), and confirm the player still has exactly one.
- **Daily Crown Auction wording.** Remove the explanatory outbid-coins text block in the main screen body before the action buttons.
- **Daily Crown Auction item details.** Show actual reward specifications in a structured display so players can scan the item, enchantment names and levels. Avoid a single dense block of prose. **Master Angler’s Rod** is the device example. Use a reward card on the main screen. Open enchantment rows for a single item or an item gallery for a bundle.
- **No lampposts in the final build.** Leave lampposts out of the final world layout. No script places them: they come from the packaged `structures/lamp_post_medieval.mcstructure`, placed by hand earlier.
  - Removing the existing lampposts is an original-world edit and needs separate approval.
  - Also drop that file from `APPROVED_DISTRIBUTABLE_STRUCTURES` in `tools/packaging/packager.py` (line 61) so it cannot be placed again. This is a packaging change and rides along with the next build's requalification.
- **Same-opponent kill limit: 30 minutes, per player, shown in game.**
  - Device observation: ExultantSiren92's repeated kills on ManualCoin7571 did not advance the streak, and nothing in game explained why. In source, the main reason was that the preview saves had no Competitive season launched, so no kill earned credit (`NOT_LAUNCHED`). The same-opponent limit would also have blocked repeat kills. Preview run #337 later launched the Competitive season on its copy.
  - **Rule for the next build (owner decisions):**
    - The same-opponent limit applies to streaks and weekly standings: **once every 30 minutes**, **per player**. A kill is refused only if this same killer already got credit for this victim within 30 minutes. Teammates do not block each other.
    - Each teammate's credited kill adds a weekly team point, so a team of four can earn up to four team points from one victim in 30 minutes. Accepted.
    - **Paid bounty claims ignore the limit.** Paid hunts use a separate eligibility check. Killing the hunt target pays out normally even when the kill gets no streak or standings credit.
    - The 30-second respawn shield is unchanged.
  - **Make it clear in game:**
    - When a kill gets no credit, tell the killer which reason applied, for example: "Kill not counted: you already got credit for [player] in the last 30 minutes. Next eligible in 12 min." The code already returns the reason, and the end time for the limit. Other reasons: no season launched, arena or another zone, teammate or recent former teammate, evening wilderness peace.
    - State the rule wherever streaks and Wind Trail are explained (Rules Guide combat chapter, streak and profile screens): "The same opponent counts once every 30 minutes."
  - **Code to change** (`killCredit` in `src/core/weekly_competition.ts`, around lines 984–1006; streaks advance only on credited kills, `src/core/combat_services.ts` around line 523):
    - The window currently lasts one hour (`HOUR`). Add a dedicated 30-minute constant for it rather than changing `HOUR`, which other code in that file uses.
    - The `blocked` check (near line 1003) currently refuses a kill if anyone on the killer's team already got credit. Change it to match the killer only.
    - Update the tests and any player-facing text that says "once per hour".
- **Verify streak power-ups are actually applied.** Add a check that players really receive each streak power, not only that the streak tier is computed. Tiers from `evaluateEffectivePowers` in `src/core/streak_powers.ts`:
  - Streak 3–4: on kill, Speed I (5 s) and hunger refill; white wind trail.
  - Streak 5–6: Speed I and Night Vision; melee Flame Strikes (2.5 s); on kill, 2 absorption hearts (30 s) and hunger refill; fiery aura and white wind trail; civic bounty qualified.
  - Streak 7–9: all 5–6 perks plus jump crits inflicting Slowness I (1.5 s), Phoenix Defiance eligibility and the 5 s hunter radar overdrive.
  - Streak 10: a real tenth eligible kill triggers Gladiator Ascension (200-coin jackpot, sweeps the bounty on the player, Hall of Fame), then resets the active streak and powers to 0. The best streak is kept.
  - Rated Colosseum matches suppress every perk, including Phoenix Defiance.
  - **Offline check:** extend the gameplay tests (beyond the existing `tests/core/streak_powers_test.ts`, which covers the tier calculation) so that a qualifying kill on the mock player results in the actual effects, durations, hunger refill, absorption and particle emission for each tier. Also check that nothing is applied in a rated arena and that powers stop when the streak resets.
  - **Runtime check:** when a power is applied, read the player's effects back and log a line such as `[STREAK_POWERS] {player, streak, applied:[...]}`, so the host can confirm in the server log that each power reached the player. Log a warning if an effect fails to apply.
  - **Device check:** on a copy with the Competitive season launched, reach streak 3 (Wind Trail) and streak 5 with credited kills (a different opponent, or the same opponent after 30 minutes), or use the operator test command. Confirm each power on the client.
- **In-game test command for streak powers.** Add an operator-only way to set a player's streak to 3, 5 or 7 instantly, so each power tier (Wind Trail, Flame Strikes and Night Vision, Slowness crits and Phoenix) can be tested on device without arranging kills.
  - Example: `!teststreak 3|5|7 [player]`, or a button in the operator menu. It applies that tier's powers exactly as a real streak would, including the `[STREAK_POWERS]` log line, so it also exercises the runtime check above.
  - Safeguards:
    - Operator only, and only on test worlds: disabled unless a test-mode world setting is on, and that setting is off on the world that launches.
    - The test streak is kept separate from the player's saved competitive streak; it never writes to it. Test streaks give no competitive kill credit, weekly standings, bounty eligibility or civic bounty, coins or Ascension. Offline tests verify that they cannot produce coins, standings points or bounties.
    - Clearing works like a real streak (death, or `!teststreak 0`). Every use is logged with operator, target and tier.
  - Add offline tests that the command is refused for non-operators and when test mode is off, and that a test streak never reaches standings or payouts.
- **Hunting Cache rewards.** Per winning team member: 64 arrows, 64 cooked beef, 16 cobwebs, 2 golden apples, 1 Regeneration potion, plus the existing shield, Swiftness I potion and Fire Resistance potion.
  - Merge like items into shared stacks so the cache fits its single 27-slot chest. For a full team of 4: 4 stacks of arrows, 4 stacks of cooked beef, 1 stack of 64 cobwebs, 1 stack of 8 golden apples, 4 shields and 12 potions (potions do not stack) = 26 slots.
  - Update `src/core/weekly_cache.ts` contents and its cache tests. Only newly awarded caches use the new contents; caches already awarded keep their recorded contents.

## December 5, 2026 · Copied-town device run 372

- **Rules Guide page buttons. Open.** The owner's screenshot shows arrows beside the Previous and Next labels and smaller text than the Contents button. Remove the arrows, label the buttons **Previous Page** and **Next Page**, and match the **Contents** font and size on every Rules Guide chapter page.
- **Save player achievements across sessions. Open.** Preserve each player's unlocked achievements and progress toward unfinished achievements. On the test copy, earn an achievement and make partial progress on another, then compare the Book of Advancements after leaving and rejoining and again after a clean server restart.
- **Wilderness streak power changes. Open.** At **5 kills**, grant **Speed II** and **Night Vision** while the tier is active. Remove the two absorption hearts on eligible kills and the fiery aura from Rampage and the higher tiers that inherit its perks. The owner reported seeing no change in hunger or saturation. Verify that an eligible kill refills both by starting with both below maximum and reading both values back after the kill. At **7 kills**, keep the revised Rampage perks, add **Strength I** while the tier is active, and make jump critical hits apply **Slowness I for 2 seconds**. Align the implementation, tests, project documentation, in-game Rules Guide, and streak unlock messages with these effects and durations.
- **Bounty compass presentation. Open.** Reuse Hunt V20 code from `BP/scripts/Utilities.js` as the basis for all three changes. Use its relative bearing and frame selection for the turning needle, its last-known-location and no-reading branches for tracking states, and its calculated forward bearing sector as the trigger for an alignment highlight. Use Hunt V20's 32 compass textures from `RP/textures/items/tracker/` and adapt the artwork for the alignment highlight. The owner confirmed Gilded Bedrock's permission to use the compass artwork in Central Town. Add Central Town's **Target offline**, **Different dimension**, and **Hunt paused** labels. Feed the needle the last sample authorized by Central Town's hunt rules and update its direction as the hunter turns between samples. Show distance and sample age only when useful. Credit and link Gilded Bedrock in the source and project documentation. Test turning, tracking states, alignment, and visible item-swap flicker on device. [Hunt V20 source archive](</Users/lraicu/Downloads/Hunt V20 (1.21.101).mcaddon>) [Gilded Bedrock](https://gildedbedrock.com/hunt/)
- **Royal Treasury low reserve and staff funding. Open.** The owner reported that the Royal Treasury still warned that its free reserve was below 250 coins after they supplied diamonds and stocked the Staff Diamond Reserve. The owner expected those diamonds to fund the Treasury. Record the balance discrepancy and investigate the funding path on the copied town.
  - The copied town's pre-session evidence shows 172 Treasury coins. During the device session the server confirmed giving 50 diamonds to ManualCoin7571's inventory. The post-deposit free balance, registered chest stock and any refill transfer are still unverified. [Copied-town balance](../../device-findings-successor/native-qualification/copied-town/logical-state-after.json#L55)
  - The warning uses free Royal Treasury coins. Personal wallet deposits, staff chest stock and committed rewards are accounted for separately. A confirmed Royal Treasury deposit credits 10 coins per ordinary diamond. Automatic staff refill requires an active weekly competition, a verified registered chest and the bank out of maintenance. [Treasury funding screen](../../device-findings-successor/1.26.60.6/source/server-addons/economy/src/gameplay/financial_gameplay.ts#L1624) [Staff reserve setup](../../device-findings-successor/1.26.60.6/source/server-addons/economy/src/gameplay/staff_reserve_setup.ts#L20)
  - Reconcile the deposit receipt and before-and-after free balance with verified staff stock, refill status and committed holds. Check whether the alert was from before the deposit, a refill was blocked, or newly credited coins moved into reward holds. Confirm whether the funding screen and warning make the reason clear to the operator.
  - Attempt 374 follow-up. The owner reported **250 required, 39 available** when accepting a hunt, despite diamonds stored at the bank. The stopped attempt 373 ledger had **37 free Treasury coins**, no registered staff chest and no Competition launch. Under Original rules, the hunt checks for a 250-coin reward reserve after routing the two-coin Saturday license fee in the proposed transaction, which explains the reported 39. The full bank diamond stock is separate from free Treasury coins. [Hunt funding check](../../device-findings-successor/1.26.60.6/source/server-addons/economy/src/core/combat_services.ts#L317)
  - **Bank setup follow-up.** The owner wants bank setup to prepare and verify the primary diamond storage automatically and configure a dedicated **Staff Diamond Reserve** as the backup for automatic Treasury replenishment. On a test copy, verify that setup leaves both sources ready, that a low free Treasury balance triggers the backup when its conditions are met, and that the funding screen shows the transfer and updated balances. Keep diamonds backing existing player balances accounted for while adding Treasury funding.

## Build plan

- **One build (owner decision).** Every open finding in this log goes into a single next build. No separate polish or feature builds, and no individual launches or testing rounds for parts of it.
- That build gets one full requalification at the end: packaging and pack checks, native capture and restore including the competitive stake, refund, Elo and payout checks, populated upgrade and rollback, and one device session covering every finding.

## Device session status

- **Device session ended (owner decision).** No further device checks on the current 16-pack candidate (`e43a9186…`).
- **Freeze the current build as an archive before any coding starts** for historical purposes: the candidate packs, release-stack manifest, receipts and evidence, kept read-only. It is not the build to deploy; the next build replaces it.
  - Order: freeze first, verify the archive, then begin implementation. No source, pack or evidence change for the next build until the archive is verified.
  - Verify the archive: record the SHA-256 of every archived file, confirm the release-stack manifest still matches `e43a9186…`, and confirm the 16 packs match their certified digests.
  - The next build is made in a separate workspace, never inside the archive.

## Next build: world layout

The next generated build has this town layout:

- **No Bounty Board.** The standalone Bounty Board monument is retired. Bounties are reached through the **Bounties NPC** at the gazebo (`economy:bounty_host`), across from the Lottery & Auctions NPC.
  - **Paid tracking compass on the Bounties NPC (owner requirement).** The NPC must offer the paid compass for tracking a bounty target. Today the NPC opens the production `!bounty` menu (`src/gameplay/gazebo_bounties.ts`), where each wanted target's screen offers **Accept hunt** for 2 coins (`TRACKER_LICENSE_COST`), which issues a target-bound tracking compass (`src/gameplay/financial_gameplay.ts`, around lines 1670–1750).
    - It only appears inside a wanted target's screen, and only when that target is wanted, is not the player or a teammate, the player is not in the arena, hunts are not paused, and the player has at least 2 coins. With no wanted players (as on the test saves) the option is not visible at all.
    - Keep this option in the NPC flow, and make it discoverable: show a line or button on the main Bounties screen explaining that a tracking compass costs 2 coins and is bought from a wanted target's screen. When no one is wanted, say so instead of showing nothing.
    - Do not wire up the older Royal Bounty Board's separate "Purchase Tracking Compass" button (`src/gameplay/combat_ui.ts`) unless it is the same paid hunt and compass path.
    - Tests:
      - Offline: buying through the NPC charges 2 coins once and delivers one target-bound compass. Check the main-screen hint both with wanted players and with none.
      - Device: on a copy with a wanted player, the hunter buys the compass from the Bounties NPC and it points at the target. A player is wanted only while a funded bounty with coins is held on them (`isWanted` in `src/core/combat_services.ts`). Make one by posting a 10–50 coin player bounty with **Post Bounty** on a launched copy such as #337; the operator test streak cannot create one. The two testers must not be on the same team.
- **Glory Standings NPC at the Colosseum.** A second NPC on the right side of the Colosseum entrance, named **Glory Standings** in red, as described in the run 333 findings. The Glory Standings button moves off the Colosseum Attendant.
- **No lampposts.** Remove the existing lampposts and drop `structures/lamp_post_medieval.mcstructure` from the packaged structures.
- **No fountain.** No pack or script places a fountain. It is hand-built in the world, so removing it is a world edit.

Removing the lampposts, the fountain and the old Bounty Board from the world are original-world edits. Each needs separate owner approval and a verified paired backup first.

## Live server updates

- **Verify save preservation for every update after launch.** Before restarting the live server with an update, verify a clean-stopped backup and compare the updated copy to the original. Check that world builds, player inventories, coins and pending credits, claims, teams, paid lottery tickets, auction bids, deadlines, and saved rewards carry forward. Keep the paired backup of the world and its matching packs for rollback. Record and verify any explicitly approved data repair separately.
