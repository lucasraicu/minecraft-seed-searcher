# Central Town device findings implementation plan

**Staged implementation · December 4, 2026.** The owner authorized the other findings first and reserved approval for Arena Ready and refunds and the grave-delay investigation. The December 5 follow-ups and work order below govern the next build. The owner chose **30 seconds to tap Ready in every mode**. Back or closing the popup reopens it on the same timer. The separate 30-second protected countdown starts as soon as everyone has confirmed and staging succeeds. [Revised device findings](workspaces/codex/evidence/DEVICE-FINDINGS.md)

## Before the first code change

Freeze the certified candidate as a read-only archive. Inventory and SHA-256 every candidate pack, the release-stack manifest, receipts and evidence. Verify the manifest digest `e43a9186dbab56f0eb34e747eaf3ff9fd5f171293f8d5454d85812f805162cf6` and the ordered 16 packs against their certified digests. Record the verification outside the archive. Start a separate successor workspace from the matched integration source and carry forward the isolated countdown wording after checking its diff. The device session on the old build is closed. [Release evidence](workspaces/codex/evidence/RELEASE-RECOMMENDATION.md)

## World used by the new test server

**The original Central Town world stays intact.** Restore a verified, clean-stopped backup of the current world and its matching packs into a separate directory for the new test server. This carries forward the town’s structures and uses its existing save. Before the first boot, verify that the server points to its own writable copy. Upgrade that copy with the successor build.

On the test copy, first verify that the town carried forward. Then apply the planned layout edits listed below and record them for the device walkthrough. Test upgrades, layout work and rollback rehearsals all use separate copies. Editing or replacing the original world, or deploying the successor to the live server, requires separate explicit owner approval.

## 1. Arena admission and refunds · owner approved

| Mode | When to send Ready to the selected roster | What a pre-fight cancellation does |
|---|---|---|
| Ranked 1v1 | Full roster of 2 | Refund both players’ actual reserved stakes once |
| Ranked 2v2 | Full roster of 4 | Refund all four actual reserved stakes once |
| Casual 1v1 | Full roster of 2 | Release both places. Zero coin or Elo changes |
| Casual 2v2 | Full roster of 4 | Release all four places. Zero coin or Elo changes |
| FFA practice | Full at 8, host **Start now** with 2–8, or existing lobby expiry with 2–8 eligible players | Release the entire selected roster. Zero coin or Elo changes |

1. Keep the existing lobby clock and host permissions. For fixed-size modes, **Start now** also requires the full roster. Lock the roster once per lobby generation, even if the host click races the last join or expiry. Show each player **Ready** and **Leave match**, the actual reserved stake or “Free,” and the same 30-second deadline. Queue entry alone gives no consent. Discard stale replies and issue at most one outstanding form per player.
2. Accept Ready only inside the registered Colosseum public area, in its dimension, with a valid reservation, current player life and no combat tag. An ineligible player sees why and where to go. Recheck the whole roster immediately before teleport. Until staging, a player who leaves the area, declines, disconnects or misses the deadline cancels the whole group. No replacement or partial FFA start.
3. After unanimous consent, obtain correlated native **ARM** acknowledgments, stage everyone at verified pit starts, obtain **ACTIVATE** acknowledgments and begin the full protected countdown. Use the configured entrance for arena return and preserve each personal spawn, including an unset spawn. During countdown, pull a player who crosses the boundary back into the pit and allow normal movement. Announce Fight only when the match becomes active.
4. If staging, teleport or protection fails partway, or someone disconnects before Fight, cancel, unwind staged players, complete native **FINISH** cleanup and release the reservation. Use one durable cancellation per match and one refund per held stake, with zero fee, Elo or rated result. On cold restart, reconcile pre-fight holds and pending spawn cleanup. A completed cancellation cannot pay again. Once active, use that mode’s existing withdrawal, elimination and settlement rules.

**Implementation and proof.** Coordinate `arena_modes_ui.ts`, `arena_checkpoint.ts`, `combat_integration.ts`, `financial_gameplay.ts`, `combat_services.ts` and `colosseum_engine.ts`. FFA currently stages entrants individually and measures its countdown from match creation. Move that clock to successful group staging. Exercise all five modes through their normal entry points. Include Back at second 29, a stale Ready after expiry, a tag or exit after confirming, duplicate starts, a failed final teleport/ACK, disconnect and restart before and after refund. Assert positions, spawn restoration, escrow totals and Elo alongside the visible outcome.

## 2. Gravestone delay · deferred by owner

**Later investigation only.** The owner reported a 5–15 second visible wait after Collect and supplied a screen recording. A previous server-side measurement of about 54 ms did not measure when the item appeared on the phone. Docker RAM pressure is a hypothesis. When this resumes, time Collect, destination-slot readback and first visible item against the recording. Capture container memory usage and limit, host swap activity and server tick delays over the same interval. Compare wilderness and fresh Colosseum samples before proposing a memory or code change.

The observed interval starts at the owner’s **first hit or use**. Run 333 has no grave-recovery events. The approximately 30-second duration alone cannot identify the cause.

1. Reproduce offline through the Grave pack’s hit and interact handlers. Trace one recovery ID with tick and elapsed time at first input, grave entity lookup and owner check, menu request and display, Collect, transfer, and verified destination-slot readback. Record rejected or busy attempts, chunk/entity availability, respawn-shield expiry and arena FINISH/ACK. Separate time spent choosing Collect from time spent waiting on the server.
2. Compare wilderness recovery while the shield is active and after expiry. In the arena, compare an eliminated player reaching their grave while a teammate is still fighting with recovery after FINISH. Use the same ordinary item and available inventory space. Repeat with a full inventory and a non-owner to distinguish valid refusals.
3. When this investigation resumes, reuse existing traces and capture missing measurements on a disposable copy. Include one wilderness death and one Colosseum death, and capture hit/use through slot readback. Fix the first demonstrated stall in the input, menu, admission or transfer path. If neither trace identifies it, retain the traces and report the finding open before proposing further native work.

**Pass condition.** The owner can open recovery promptly and Collect transfers available items without waiting for shield expiry or match end. Verify on both sides of the fix, with timings. Keep the 30-second PvP shield, ownership check, exact item metadata and leftovers. A repeated click, full inventory or interrupted write cannot lose or duplicate an item. Reuse the Grave recovery VM, menu and transfer tests.

## 3. Kill credit and paid hunts

| At the authoritative death event | Streak and weekly standings | Paid hunt |
|---|---|---|
| Eligible wilderness kill, first credit for this killer/victim pair in 30 minutes | Credit normally | Pay if the hunter has a valid accepted hunt on the funded target |
| Same killer/victim pair at 29:59 | No credit. Show the victim and time remaining | A valid accepted hunt still pays once |
| Same pair at exactly 30:00, or another eligible teammate kills the victim | Credit normally. Four teammates may earn four team points during an open scoring week | Check this hunter, target, funded episode and hunt rules independently |

In `weekly_competition.ts`, use a dedicated 30-minute constant and match stable killer and victim IDs. Blocked attempts do not extend the window. For an old one-hour entry, derive its credited time from its stored expiry and original window, then apply the new duration once. Version new entries so a restart cannot shorten them again. Preserve independent schedule clocks, the respawn shield and historical scores.

In `combat_services.ts`, capture scoring and paid-hunt outcomes together under the existing victim/life receipt. The current payout path already checks acceptance and funding but reads the scoring reason for a team check. Evaluate existing hunt restrictions directly, including target/episode, team, verified wilderness death and hunt pause. Preserve recorded outcomes and award holds on replay, including deaths captured before upgrade. Tell the hunter separately when a bounty paid and why a kill earned no credit. Surface the actual rejection reason in game, including an unlaunched season, and put the 30-minute rule in the guide and streak/profile screens.

**Proof.** Test 29:59, 30:00, teammate independence, team changes, old entries and cold replay. Fund and accept a fresh episode between two same-pair kills. Prove exactly one payment for the second death and zero extra streak or weekly points. Also test an expired or unaccepted episode, a wrong hunter and a paused hunt. On a launched disposable copy such as #337, post a 10–50 coin bounty between non-teammates and verify the gazebo NPC charges 2 coins once for one target-bound working compass. Show the purchase hint and the empty wanted list on the main screen.

## 4. Protected items, new rewards and rollback

| Asset | Implementation | Acceptance |
|---|---|---|
| Server Card, Book of Advancements, Grave Key, Rules Guide | Add the missing Rules Guide to the Grave exclusion used by normal and combat-log deaths. Check all four against Economy’s protected list and preserve the compass’s separate treatment. In `portable_items.ts`, count inventory, offhand and cursor. Record issuance per player and item after slot, lock and keep-on-death readback. A full inventory leaves issuance pending. A verified copy after interruption completes the missing record. Refuse and log duplicate issue attempts. | Die with all four, recover the grave, move a guide through cursor/crafting grid, fill the inventory, and restart between delivery and record save. Exactly one of each survives. Only an operator can clear one player/item record for reissue, with an audit entry. The guide explains this remedy. No holder migration, join cleanup or evening sweep. |
| New Hunting Caches | Update new awards and verify the native potion factory produces drinkable Regeneration. | Fresh awards for teams of 1–4 get, per member, 64 arrows, 64 cooked beef, 16 cobwebs, 2 golden apples, a shield and one each of Regeneration, Swiftness I and Fire Resistance. Four members use 26 of 27 slots. Check that a new award delivers once. |
| Populated world and financial records | Hash a clean-stopped world with matching BP/RP, pack order, permissions, settings and runtime. Upgrade a disposable copy, cold-reopen it, then restore the complete prior pair to an empty destination and cold-boot it. Reuse the stopped-save comparison and production ledger reader. | Compare builds, coins and pending credits, land claims, teams, paid lottery tickets, Crown bids, deadlines, arena holds and bounty awards. Exercise a pending claim once before and after restart on the test copy. Retain the pre-upgrade pair and any post-upgrade writes separately. Every post-launch update needs this preservation check before reopening. Record any separately approved repair and its exact delta. |

Use `weekly_cache.ts` in core and runtime, `place_hunting_cache.ts` and the Teams reward screens together. Successor qualification skips dedicated pre-upgrade inventory comparisons and legacy Hunting Cache fixtures. [Save contract](workspaces/codex/SAVE-CONTRACT.md) · [Existing populated upgrade evidence](workspaces/codex/evidence/integration-reviewed-inputs/populated-upgrade/README.md)

## Remaining findings in the same build

| Area | Deliverable and device check |
|---|---|
| Colosseum, stalls and chat | Attendant shows personal Elo, record and balance, then Rules first. Move standings to a red **Glory Standings** NPC on the right of the entrance. Fit “Combat is protected until the countdown ends.” on a phone at current size. Show one in-world stall label, yellow when occupied. Announce completed stall openings/upgrades and successful deposits of at least 10 diamonds with player and exact amount. Verify a small deposit and a withdrawal stay private. |
| Guide and colors | Use the shared STYLE.md formatting helper across menus/messages. Give Rules Guide chapters short pages, page counter, Previous Page, Next Page and Contents. Place the approved player-only VCMC walkthrough after Getting Started, verify app labels, cover the pinned commands and credit VCMC. Keep VCMC bytes pinned. At authorized launch setup, the operator disables **Give command books to new players** on the actual launch world. Retain voluntary book access. |
| Crown Auction | Remove the outbid-coins paragraph. Build the reward card from the actual saved reward specification. Check Master Angler’s Rod enchantment names and levels and a multi-item gallery. Preserve the bid, reward and delivery record. |
| Streak powers | Exercise actual effects, durations, hunger, particles, melee and jump triggers, Phoenix and radar at tiers 3, 5 and 7. Check rated suppression and reset. Run a real eligible tenth kill through funded Ascension, 200 coins, bounty sweep and Hall of Fame. Read effects back and emit the requested application log or warning. Provide audited operator-only test tiers 3/5/7 and clear with 0 or death. Test mode defaults off and stays off at launch. Test tiers use the real effects path with zero saved streak, standings, bounty or coin changes. |
| Test-server town layout | On the copied town, remove the hand-built fountain, old standalone Bounty Board and existing lampposts. Verify the Bounties NPC at the gazebo opposite Lottery & Auctions and the red Glory Standings NPC on the right of the Colosseum entrance. Set them up on the copy where needed. Remove the lamppost structure from the distribution allowlist and verify the package. Applying any of the three removals to the original world requires **separate owner approval for each edit and a verified paired backup first**. |

### Protected-item HUD follow-up · December 5

The owner approved vertical stacking and shorter tooltips after testing build `c1e07482…`. Keep **Coins | Pending | Kill Streak** visible above the native item tooltip. Put grave directions on a separate row between them while the Grave Key is selected, and clear that row immediately when the player switches away. Keep the Rules Guide tooltip above its **Use Item** button. For Server Card, Book of Advancements, Grave Key and Rules Guide, show the item name over one consistent line, **Can’t Drop • Kept on death**.

Coordinate the Economy HUD writer and shared notice handling with the Gravestones direction producer and the Bedrock HUD resource layout. Keep urgent notices readable and preserve item protections. Remove the existing three-second balance hide as part of the stacked layout. The earlier ten-second proposal is superseded.

On the copied town with the full pack stack, verify both mockup layouts on a phone, all four tooltips, rapid hotbar changes, and the longest grave directions at supported GUI scales. The balance and active tooltip must remain visible together without overlap or clipping, and switching from the Grave Key to the Rules Guide must clear the distance immediately. Check that urgent notices, VCMC and advancement overlays still render. [Device evidence](workspaces/codex/evidence/DEVICE-FINDINGS.md#december-4-2026--preview-run-334)

### Rules Guide navigation

Build **Previous Page** and **Next Page** with the same label formatting as **Contents**. Remove arrow glyphs from the labels and arrow icons from the buttons. On a phone, check first, middle and last pages for matching font and size. Tap each available control and confirm its destination and page counter.

### Achievement persistence

Use the existing per-player advancement record. Save unlocks and partial counters when progress changes, and load the saved record before initializing the Book of Advancements on join. On the copy, earn one unlock and advance another achievement partway. Record the unlock and exact counter, then compare both in the book after rejoining and again after a clean server restart. Advance the counter once more to verify it continues from the saved value.

### Wilderness streak powers

Update the existing streak effect and cleanup paths. At **5 kills**, grant **Speed II** and **Night Vision** while active. Remove Rampage’s two absorption hearts and fiery aura, including at higher tiers. Start with hunger and saturation both below maximum, make an eligible wilderness kill, and read back both values to prove each refills to maximum.

At **7 kills**, retain the revised tier-5 perks and add **Strength I** while active. Apply **Slowness I for 2 seconds** to the victim of a jump critical hit. Compare a normal hit and a jump crit, check expiry, and verify tier effects clear on reset and respect rated-match suppression. Update tests, project docs, the Rules Guide and unlock messages with the same effects and durations.

### Bounty compass

Reuse Hunt V20’s relative-bearing calculation, frame selection, no-reading branches and forward sector from `BP/scripts/Utilities.js`, plus its 32 needle frames from `RP/textures/items/tracker/`. Feed the calculation Central Town’s last authorized target sample. Recalculate the frame as the hunter turns between samples and highlight the forward sector when aligned. Keep the existing license, hunter, target, episode and sampling rules.

Use **Target offline**, **Different dimension** and **Hunt paused** for those states. Show distance and sample age with a usable reading. Credit Gilded Bedrock in source and docs. On a phone, turn through a full circle between samples, enter and leave each state, and check that alignment changes promptly and the held item does not visibly flicker.

### Bank setup and hunt funding

Use the existing bank setup to prepare, register and verify the primary diamond storage and the dedicated **Staff Diamond Reserve** backup. Reuse valid registrations on repeat setup. Verify chest identity and stock before reporting success. Keep diamonds backing player balances accounted for separately from spendable Treasury coins.

Reconcile the copied-town case against the ledger. Attempt 373 recorded 37 free Treasury coins, no registered staff chest and no competition launch. The proposed 2-coin license fee explains the displayed 39 against a 250-coin requirement. Test a confirmed ordinary-diamond deposit through `!treasury` at 10 coins per diamond and retry the hunt. Separately, with an active competition, bank out of maintenance and low free Treasury, trigger the existing staff refill. Compare chest stock, free coins and committed holds before and after, repeat the check across restart, and verify the funding screen shows the actual transfer or the condition blocking it.

## Work order and release decision

1. Use the verified town copy for the December 5 follow-ups. Implement the HUD, guide buttons, achievement persistence, streak powers, compass and bank setup through their existing paths. Run each focused check above.
2. Arena Ready and refunds received owner approval. Keep grave-delay work deferred until the owner resumes it. Record its open device checks separately from qualification of the other changes.
3. **One combined qualification** follows focused offline checks. Run strict type checks, relevant core/gameplay/Grave suites, packaging and pack-order/hash checks, exact-source native capture and cold restore for stakes, refunds, Elo and payouts, then populated upgrade and paired rollback. Use the single final device session for all findings. Arrange four fighters for physical 2v2 coverage if available and record which modes had physical versus native coverage. Exercise a real paid hunt, client powers, HUD, guide, stalls, auction and generated layout. Record actual coverage and any blocker against the successor digest.
4. Hand over the new test server with the copied town and its connection details for the device session. After the walkthrough, submit the results for the separate live-release decision.

**Plan review.** One read-only Gemini High critique flagged the old FFA timer, partial staging, interrupted item delivery and the cache placement path. Cache testing now focuses on new awards. For a full inventory, the agreed behavior is to wait for space and verify delivery on retry. The rollback rehearsal restores the verified world-and-pack backup into an empty test directory. The grave’s cause remains open until a trace identifies the delay.
