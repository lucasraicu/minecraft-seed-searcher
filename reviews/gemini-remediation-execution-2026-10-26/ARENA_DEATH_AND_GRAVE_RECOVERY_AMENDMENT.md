# Arena deaths and gravestone recovery amendment

Date: 2026-10-27. Status: approved by user on 2026-10-27: “continue where you left off. I approve of your ammendment”. Direct Codex, no Gemini. No live deployment authorized.

## Confirmed match timing and hunted-player rules — 2026-10-27

User confirmed a shared **three-minute acceptance window**, starting when the complete group of2or4receives the invitation, not when the first fighter accepts. The operator registers the actual entrance block/bed; touch/controller/keyboard interaction confirms readiness and saves the temporary spawn through a correlated Grave acknowledgement. Missing acceptance cancels preparation and returns all reserved stakes without a fee.

After every fighter accepts, teleport the group to the reviewed, origin/rotation-adjusted pit starts and verify positions. Activate arena protection only after this staging step, then show a protected **30-second on-screen countdown**. Start actual combat only after the entire countdown and a final readiness check; display Fight only after that transition succeeds. A bounded boundary guard returns living fighters who leave the fighting bounds; dead/eliminated fighters await the normal entrance respawn and may collect graves as spectators.

Hunted players may participate and keep their existing bounties. Bounty expiry continues normally. Outside hunters cannot interfere during staged countdown or active combat. **A reservation/invitation alone does not grant immunity or disable normal wilderness hunting/powers outside the protected Colosseum.** Source must distinguish RESERVED from ADMITTED/DEAD, reject a changed/dead incarnation during staging, and keep grave XP protection inactive until actual staging is acknowledged. This was explicitly confirmed by the user after clarification.

The full structure's public area, including seats and entrance, is protected from spectator combat; the inner fighting footprint remains separate for fighter containment. Protect both directions of attacks and resolve projectile owners, not just the projectile entity. Later spectator-potion approval above permits this interference; direct attacks and arrows still require isolation.

## Confirmed spectator potions — supersedes prior effect-isolation requirement

User explicitly chose “allow any potions.” Spectators may apply beneficial or harmful potions to active fighters, including Instant Harming, weakness and poison. Their direct attacks and arrows remain prohibited; spectator involvement earns no arena purse, wilderness bounty payout or streak/Slayer credit. Countdown damage protection remains; this exception applies to living ACTIVE fighters only. Regular server PvP restrictions remain outside arena matches.

Measured native evidence: weakness applies without a hurt event; Instant Harming reports cause `magic` and its thrower with no damagingProjectile; poison ticks report magic without an attacker. Accordingly the supported native player-magic damage path is permitted on active fighters rather than trying to infer an unavailable potion source. This does not create a global magic-damage exemption. Do not claim the damage-event guard prevents all delayed potion effects outside the arena.

`NATIVE_INSTALLED_ARENA_POTIONS_PASS_20261027.json` verifies current source's installed opponent damage, spectator attack blocking, actual weakness/harming/poison throws, gold-heart/Totem survival, confirmed death/grave/XP and financial purse. Physical checkpoint input and client presentation remain unqualified. Stopped-process restore remains a separate check.

## Objective and confirmed decisions

Replace predicted lethal-hit knockouts with actual Minecraft deaths. Two players (1v1) or four players (2v2) agree to a match and acknowledge an entrance checkpoint before admission. A touch/controller-compatible interaction with the registered entrance block or bed saves and verifies their temporary entrance respawn point; do not depend on punching or sleeping. Preserve each player's previous spawn, including an unset spawn.

In 1v1, death eliminates the fighter. In 2v2, an eliminated fighter cannot rejoin; their teammate continues until one whole team is eliminated. Confirmed final deaths determine the winner. Preserve existing disconnect, timeout and financial settlement rules unless contradicted by these decisions. Resolve simultaneous opposing final deaths together before paying; draw rather than arbitrarily crown the first callback's opponent.

Players use their own gear, normal wear, normal effects, potions, golden apples and Totems. Wilderness streak powers and Phoenix remain suppressed; arena deaths do not change wilderness current/best streaks, Slayer totals, charges or hunt entitlements. No custom estimate of golden hearts determines defeat.

Arena deaths create owner-protected graves holding their actual remaining items. Preserve all XP for arena deaths, without spawning duplicate XP orbs. Dead fighters respawn at the entrance, including if their teammate is still fighting; afterward restore their prior home spawn without moving them home. A dead fighter's pending entrance respawn survives match settlement, disconnect and restart. Eliminated fighters may collect their own grave during the ongoing match but remain eliminated.

Anyone may enter or watch during matches. Only living, registered opponents in the same active match may attack one another. Outsiders and eliminated players cannot attack or be attacked in the arena. Cover attacker or victim crossing a boundary, projectiles and indirect effects; allow spectator potion interference under the later confirmed rule above. Do not silently strip legitimate fighter effects. Physical movement access is public, not a guarantee that spectators cannot obstruct sight lines; retain this limitation in client acceptance.

Between matches, entry remains open, with no arena combat, scoring or rewards. Arena-local build/tamper protections remain; movement access does not authorize placing hazards or altering fixtures.

## Proposed direct recovery for all graves

Global direct inventory recovery is included in the approved amendment. Use an owner-only native form opened through ordinary interaction/key use. Transfer actual stored ItemStacks into available inventory space; preserve item data and durability. Do not reconstruct items from names or spawn them onto the ground. Leave everything that cannot fit in the grave. No automatic equipment replacement is included in this proposal.

Remove a grave automatically only after both inventory and equipment custody are verified empty. The reusable key remains. A partially collected grave retains navigation, ownership and contents. Qualifying grave-retrieval milestone evidence follows actual successful keyed item transfer, not menu opening or discard.

Latest explicit user decision: provide an owner-only **Remove gravestone and discard remaining items** button, including for nonempty graves. Show remaining contents and an explicit permanent-loss confirmation. Cancel leaves everything intact. Revalidate owner, grave identity, contents revision and active transfer state after the form returns; changed contents require a fresh confirmation. Delete stored native items deliberately, then verify emptiness before removing the marker/entity. Fence interrupted or ambiguous operations; never restore discarded items by replaying a saved inventory. Discard does not grant a successful-retrieval milestone. Administrative ownership bypass is not added by this amendment.

## Architecture and execution order

1. Core/runtime: change match elimination to confirmed death, keeping stable account/match/life identity and existing durable financial settlement. Update `src/core/colosseum_engine.ts`, `src/runtime/combat_runtime.ts`, `combat_lifecycle.ts` and recovery codecs only as required. Version new saved records; do not overwrite unrelated financial changes.
2. Gameplay: update `src/gameplay/combat_integration.ts`, `financial_gameplay.ts` and `arena_setup_ui.ts`. Save prior spawn and checkpoint acknowledgement before starting; verify staging/respawn setup before charging or starting. Restore acknowledged players on failed admission and follow existing refund rules. Distinguish arena respawn from wilderness death before compass cleanup or streak processing. Update readiness text/certification rather than flipping the old knockout flag.
3. Grave adapter: update `server-addons/compatibility/vendor/grave/scripts/grave.js` and focused helper modules if needed. Integrate an authoritative arena-death context independent of callback ordering and position alone. Bypass arena XP loss/orb creation at the producer. Implement owner-only recovery/discard, per-grave serialization and native custody checks. No global keepInventory or immediate-respawn rule change.
4. Tests and documentation: replace superseded no-grave arena expectations; retain wilderness regressions. Update affected compatibility tests, economy core/gameplay/runtime tests, qualification reports and the unified plan with honest scope. Rebuild matched economy and compatibility development packages only after checks pass.

## Self-review: material risks and acceptance

- Death listeners in separate packs can run in different orders. Arena membership must be published before combat; both producer and consumer must recognize a stable match/death identity. Position-only skipping is insufficient.
- Current death/respawn code removes bounty compasses before distinguishing arena deaths. Fix this while preserving normal wilderness removal.
- Current grave addon zeros XP and creates XP orbs. Refunding levels later would duplicate XP and lose fractional progress; preserve exact total XP at the death producer with replay-safe records.
- A native inventory move and a durable save are not one atomic operation. Use actual container custody and bounded observed-state recovery; ambiguous item writes stay held rather than blindly replayed. Never trade duplicate prevention for silent item loss.
- Public spectators must not damage, heal or grant effects to fighters. Native proof must cover splash/projectile ownership, lingering effects and a shooter moving across the boundary; unsupported cases keep arena admission closed until fixed or explicitly reviewed.
- Grave collection during 2v2 must not restore fighting status. Grave placement must not destroy arena fixtures; adjacent deaths and full inventories must preserve all stored items. Discard must not bypass another owner's protection or grant milestones.
- Restore the prior spawn only after the pending arena respawn is delivered, even if the match already settled. Reconnect/new entity identity must not skip that obligation.

Required automated checks: 1v1/2v2 outcomes, simultaneous finals, repeated death callbacks, disconnect/restart recovery, one settlement, full/partial inventory, custom item metadata, armor/offhand custody, duplicate input, failed writes, foreign owner, stale forms, discard cancel/confirm/recovery, exact arena XP, prior/unset spawn restoration, wilderness stats/compass preservation, spectator damage/effect isolation and inactive public access.

Native acceptance: actual death/grave/respawn round trip, normal Totem/absorption handling, exact XP and equipment custody, partial recovery/discard, spectator projectile/effect isolation, durable replay and stopped-world restore. Human-only gaps remain open for phone/iPad acceptance; mocks or custom mobs do not certify player death handling.

Complexity: substantial cross-pack change, implemented sequentially in Codex to avoid shared-file conflicts. Reuse existing geometry, match settlement, owner protection and test infrastructure. No further absorption-prediction experiments are needed for this design.

Native budget: current used 5,112.50 of approved 5,257.79 seconds; 145.29 remain, insufficient for a normal run plus the mandatory 140-second cleanup reserve. User approved up to 300 additional seconds (new cumulative cap 5,557.79) specifically for disposable arena-death/grave/respawn tests. Approval is recorded in NATIVE_CAPABILITY_BUDGET_APPROVAL.json; further runs remain bounded by this total and actual need. No live-world changes or device certification.
