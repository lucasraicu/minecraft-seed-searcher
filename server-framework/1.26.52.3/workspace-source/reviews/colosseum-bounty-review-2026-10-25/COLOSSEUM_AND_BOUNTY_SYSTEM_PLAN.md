# Colosseum, Bounty Board and Slayer Leaderboard — revised implementation plan

> Historical reviewed ruleset. The user subsequently expanded the economy, civic bounties, lotteries and powers. Use [GEMINI_FULL_IMPLEMENTATION_PLAN.md](GEMINI_FULL_IMPLEMENTATION_PLAN.md) for the current full audited proposal and its explicit unresolved decisions. Preserve this file as evidence of earlier confirmations; do not combine its superseded monetary rules with the new proposal.

Reviewed 2026-10-25 (America/Los_Angeles).

**Status: revised proposal with explicit open decisions; not implementation approval.** This revision replaces the technical and accounting proposals in the original combat plan. It incorporates the user's Outlaw Bond, combat-fee, evening-expiry, disconnected-teammate, draw and tracker-fallback answers in this conversation. Unanswered gameplay choices remain OPEN; no default is implied. No combat implementation or live placement has been performed by this review.

## 1. Scope and authority

Build a unified Gladiator Plaza containing a Colosseum, bounty terminal and Slayer standings, integrated with the existing bank, lottery and GraveStones systems.

Retain these requested features:

- Automated 1v1 and 2v2 matches, with 5/10/25 coins staked per player.
- Zero item loss and zero equipment degradation in arena matches; knockout rather than death; full health at match conclusion; six seconds on the sand for the GG countdown before plaza return. In 2v2 this means all four participants.
- The Dual-Pool Bounty Model (50 Civic + 50 Player = 100 Max): The server maintains a 50-coin Game Bounty Pot funded by combat fee overflow. A 5-kill Rampage automatically stakes the 50-Coin Civic Bounty on the Outlaw. Players can contribute up to 50 coins in player-posted bounties (in multiples of 10), creating a maximum possible jackpot of 100 coins (20 Diamonds). Zero money is seized from players' bank accounts for hitting killstreaks.
- Hunter Abilities: 2-coin Lodestone Tracker Compass updating every 30 seconds toward the target's general area; Silent Stalker (footstep/block sounds silenced within 100 blocks of target); Executioner Sense (target leaves faint red particle blood trail when below 4 hearts). Native compass retargeting requires qualification; HUD action-bar tracking while holding the compass is the approved fallback if arbitrary block-free retargeting is unavailable.
- Huntee (Wanted Target) Abilities: Heartbeat Warning pulsing within 150 blocks ("You feel eyes watching you... a hunter is near"); Adrenaline Dash (5-second burst of Speed II on first damage from a hunter, 2-minute cooldown); Turn the Tables (killing your hunter grants +3 Hearts and a 5-coin Self-Defense reward transferred directly from the defeated hunter's bank account, while the bounty remains active on the board).
- Evening Survival Payoff (9:30 PM Chicago time): If an Outlaw survives until 9:30 PM, they win the full 50-Coin Civic Bounty + 50% of player-posted bounties (up to 25 coins; remaining 50% refunds to posters, posting fees retained). Total survivor payout up to 75 coins. The Game Pot empties to 0 and naturally refills back to 50 from combat fee overflow. If a hunter slays the Outlaw before 9:30 PM, the hunter receives 100% of both pots (up to 100 coins) and the original poster receives the Outlaw's Severed Player Head. Contracts posted before 8:30 PM expire at 9:30 PM same-day; contracts posted after 8:30 PM roll over to 9:30 PM the following calendar date.
- Ten-second wilderness combat tagging and anti-disconnect consequences: arena disconnects retain gear with safe full-health plaza return on login; 1v1 forfeits, while a disconnected 2v2 player is eliminated and their teammate continues. Wilderness tagged disconnect requests execution/native grave and hunter bounty/trophy, subject to feasibility.
- Sanctioned combat statistics, a three-kill Killing Spree cue, a five-kill Outlaw trigger, Slayer crown, richest-player dollar symbol, combined status, subtle particles and dethrone alerts. Cumulative Killstreak perks: 3-4 Kills: Speed I (5s) + full hunger on kill; 5-6 Kills: permanent Speed I + Night Vision + Flame Strikes (2.5s burn on hit) + 2 Golden Absorption Hearts on kill; 7+ Kills: Thunderclap Crits (1.5s Slowness I on jump crits) + Phoenix Defiance (strictly one-time-per-streak lifeline: 5-block shockwave + heals 4 hearts + Speed II for 4s + temple gong).
- Glory Elo is strictly exclusive to Colosseum Arena matches (zero Elo is awarded or lost from wilderness bounty hunts). Rating starts at 1,000, uses K=32 and a 500 floor, with exact-average 2v2 team ratings. Winner gains remain normal when a loser's deduction is clamped at 500, as explicitly confirmed by the user.
- A disconnected 2v2 player receives zero winner payout and zero Elo gain. If their teammate wins alone, that teammate receives the entire 90% team purse. A match exceeding five minutes or simultaneous knockouts of both final fighters is a draw: full stake refunds, no house fee, zero Elo change.
- No spectator betting. Proximity voice chat is an external server/client dependency; this feature does not supply voice transport.

The Two-Pillar economic architecture links the Royal Event Treasury (10,000c / 1,000 Diamonds backing, T_royal) to guarantee 50c Civic Rampages, 200c Gladiator Ascensions, and the 200c Saturday Grand Mega Jackpot with zero delays or shortfalls (10c Mega tickets reimburse the Treasury). The Daily Lottery is 100% organic, starting at 0 each morning and swelling live from 5c tickets and commercial fees (capped at 100 coins, with all daily excess permanently burned). Strictly preserves C + J_total + L_daily + T_royal + B_t = 10R.

Reference requirements: [lottery funding/schedule](../manual-bank-setup-2026-10-25/LOTTERY_FINAL_FUNDING_AND_SCHEDULE.md), [daily wealth announcement](../manual-bank-setup-2026-10-25/DAILY_WEALTH_ANNOUNCEMENT.md), [combined bank plan](../manual-bank-setup-2026-10-25/COMBINED_IMPLEMENTATION_PLAN.md), and [storage/optimization acceptance](../manual-bank-setup-2026-10-25/PLAYER_STORAGE_COLUMNS_AND_FINAL_OPTIMIZATION.md). This is a combat addendum, not a replacement bank implementation plan.

## 2. Verified baseline and corrections

| Item | Verified evidence and resulting correction |
|---|---|
| Production schema | `src/core/storage.ts` exports `CURRENT_SCHEMA_VERSION = 2`. Schema 3 in the old combat plan is a future proposal, not deployed state. Reconcile with the financial-core owner before selecting any migration version. |
| Runtime target | Economy BP declares minimum engine `[1,26,50]`, `@minecraft/server` `2.11.0-beta` and UI `2.3.0-beta`. Development packages pin `2.11.0-beta.1.26.50-stable` / `2.3.0-beta.1.26.50-stable`. Replace ambiguous “BDS 1.21+ / Script API 1.26.x” with exact tested server build, manifest and package identities in qualification receipts. Minimum engine version is not proof of an installed server build. |
| Damage interception | Installed declarations include `EntityHurtBeforeEvent.cancel` and mutable `damage`. The callback runs with restricted execution. Existence of the types does not prove no-loss runtime behavior. |
| Disconnect callbacks | Installed declarations include BOTH `beforeEvents.playerLeave` and `afterEvents.playerLeave`. Before-leave supplies a Player under restricted execution; after-leave supplies ID/name. Neither proves that killing, clearing inventory or transferring items at disconnect is supported. |
| Tracking | No `lodestone`/compass-target API declaration was found in the pinned SDK. Arbitrary native compass retargeting is unqualified, rather than promised. |
| Arena asset | Strict NBT parse: `structures/arena_colosseum.mcstructure`, 43×27×43, two 49,923-entry layers, 122 palette entries, no out-of-range palette indices. |
| Board asset | Strict NBT parse: `structures/bounty_board_monument.mcstructure`, 11×9×5, two 495-entry layers, 14 palette entries, eight frames, one lectern, eight block-entity records. |
| Packaging | Neither asset was found under `economy_bp/structures/`. Both source files exist; asset packaging and in-game qualification are NOT complete. Valid NBT does not prove valid current block states, geometry, collision or interaction. |
| Financial prerequisite | The handoff records the storage qualification gate as closed. Do not assume it has since passed; obtain current independent receipts before production financial integration. This review does not rerun or alter those experiments. |

Asset hashes/counts are preserved in [ASSET_INSPECTION.json](ASSET_INSPECTION.json). The original artifact is preserved separately as [ORIGINAL_COLOSSEUM_AND_BOUNTY_SYSTEM_PLAN.md](ORIGINAL_COLOSSEUM_AND_BOUNTY_SYSTEM_PLAN.md). The external artifact changed during review; [the later snapshot](EXTERNAL_PLAN_CHANGED_DURING_REVIEW.md) and [its diff](EXTERNAL_PLAN_DRIFT.diff) preserve that evidence. The user subsequently confirmed its 9:30 PM Chicago expiry, 8:30 PM rollover, four-hour cancellation lock and 9:30 PM Outlaw return, superseding the earlier 24-hour survival period. Exact boundary and Outlaw-rollover cases remain open. Neither external snapshot is treated as implementation approval.

The user then requested review of further additions: [added-rules snapshot](EXTERNAL_ADDED_RULES.md) and [delta](ADDED_RULES.diff). These supply the per-target cap, arena/bounty separation, disconnect table, streak resets and Elo parameters. Subsequent chat answers refine 2v2 disconnect elimination and Elo-floor behavior. Rules from the source are distinguished below from remaining edge decisions; review does not authorize implementation.

## 3. Decisions required before dependent implementation

Confirmed portions are distinguished from remaining open decisions.

| ID | Status | Required rule |
|---|---|---|
| D1 | CONFIRMED | Two-Pillar Economy: Royal Event Treasury (10,000c / 1,000 Diamonds) guarantees 50c Civic Rampage, 200c Ascension, and 200c Saturday Mega Jackpot (10c tickets reimburse Treasury; min 3 buyers). Daily Lottery is variable starting at 0, funded by 5c tickets + fees, capped at 100c with excess permanently burned (nightly 10 PM draw, min 2 buyers). C + J_total + L_daily + T_royal + B_t = 10R. |
| D2 | CONFIRMED | Outlaw Bond seizure is abolished (0 coins seized from players). Backed by the 10,000-coin Royal Civic Reserve (same as Ascension), the server automatically stakes a guaranteed, full 50-Coin Civic Bounty ($5 Diamonds) the moment a player reaches a 5-kill Wilderness Rampage (zero partial pots or delays; arena duels cannot spawn civic bounties). |
| D3 | CONFIRMED | 9:30 PM Chicago Survival Payoff: Outlaw earns the full 50-Coin Civic Bounty + 50% of player-posted bounties (up to 25 coins; 50% refunds to posters). Total outlaw survival up to 75 coins. Game pot drops to 0 and naturally refills back to 50 from fees. If slain before 9:30 PM, hunter receives 100% of both pots (up to 100 coins) + severed head. |
| D4 | CONFIRMED | Arena knockouts never claim bounty escrow; bounty kills require wilderness outside the bank/Colosseum safe zones. Conversely, wilderness bounty kills NEVER award or modify Glory Elo; Glory Elo is 100% exclusive to rated Colosseum arena matches. |
| D5 | PARTLY CONFIRMED | Arena gear retained, no death/grave, safe full-health plaza return on login; 1v1 disconnect forfeits. A 2v2 disconnect eliminates only that player while the teammate continues; the disconnected player forfeits all winner payouts and Elo gains, and a solo-winning teammate receives the whole team purse. Wilderness tagged disconnect requests execution/native grave and hunter bounty/trophy, subject to feasibility. Still OPEN: kicks/shutdown/crash exceptions, Elo losses/forfeit KO scoring and disconnect-to-streak treatment outside a wilderness tag. Scripts cannot infer intent. |
| D6 | CONFIRMED | Dual-Pool Bounty Model: 50-coin Server Civic Pot + up to 50 coins Player-Posted Pool = 100 coins max aggregate jackpot per target. Zero target funds seized. Same-day 9:30 PM Chicago expiry before 8:30 PM and next-day rollover after 8:30 PM; 4-hour manual cancellation lock for player posters (refunds principal, retains fee). Automatic expiry operates independently of manual cancellation lock. |
| D7 | CONFIRMED | Player-funded postings/contributions must be 10,20,...,100 coins; fee=reward/10, an exact integer 1..10. Reject other amounts before debit; no rounding or posting-fee carry. |
| D8 | OPEN | Kill attribution, assist handling, contract acceptance requirements, number of hunters/contracts per account, self/party claims, repeated-opponent cooldowns and other anti-farming rules. “Sanctioned only” alone cannot detect cooperating friends/alts. |
| D9 | CONFIRMED | Cumulative killstreaks & Ascension: 3-4=Speed I (5s) + full hunger; 5-6=Perm Speed I + Night Vision + Flame Strikes (2.5s) + 2 Golden Hearts; 7-9=Thunderclap Crits (1.5s slow) + Phoenix Defiance (1-time shockwave + 4 hearts + Speed II for 4s) + Hunter Radar accelerates to 5s; 10=Gladiator Ascension (100-coin jackpot + Hall of Fame + graceful streak/power reset to 0). Best streak permanently recorded. |
| D10 | PARTLY CONFIRMED | Over five minutes of active combat, or simultaneous knockouts of the final fighters on opposing sides: DRAW, full refund of every original stake, no fee, zero Elo changes. A disconnected 2v2 teammate gets no winner payout; the solo winner receives the entire 90% purse. Still OPEN: clock semantics under lag/restart, timeout-versus-final-KO ordering, exact simultaneity definition, ring escape/portals, ready timeout, cancellation/uneven-team rules and administrative voids. Stake refunds on a draw are distinct from winner payouts and preserve the user's full-refund rule. |
| D11 | CONFIRMED | Hunter and Huntee Ability Kits confirmed: Hunter: 2-coin compass tracking updating every 30s (action-bar fallback approved if native compass retargeting unavailable), Silent Stalker (silenced footsteps/blocks within 100m), Executioner Sense (red blood trail below 4 hearts). Huntee: Heartbeat Warning (within 150m), Adrenaline Dash (5s Speed II on first hunter damage, 2m cooldown), Turn the Tables (killing hunter grants +3 Hearts and 5-coin reward transferred from defeated hunter; bounty remains intact). |
| D12 | PARTLY CONFIRMED | Include Glory Elo: initial 1,000, floor 500, K=32, standard 400-point logistic expectation and exact-average 2v2 team ratings. Normal winner gain plus independent loser-floor clamping; rating need not be zero-sum. Disconnected players receive no Elo gains; a draw changes nobody's Elo. Still OPEN: disconnected-player loss on team defeat, other forfeit/AFK rating rules, rounding tie convention, unplayed/partial matches and rating pools. No decay is specified. |
| D13 | OPEN | Slayer ties, zero-score/offline crown ownership, richest ties, and whether player bounty/arena/Outlaw escrow contributes to ranked wealth. Preserve existing approved job wealth rules; do not silently extend them to combat escrow. |
| D14 | OPEN | Gear model/consumables and whether a qualified loaner-kit/native-custody design is acceptable if personal-gear zero-wear cannot be guaranteed. Trophy heads are now explicitly requested for wilderness claims; exact player likeness requires capability proof. Knockdown pose, extra announcement schedules and unverified visual IDs remain qualification/scope decisions. |
| D15 | OPEN | Commissioned origin, dimension, rotation, world boundary and safe plaza/spawn/eliminated-player positions; online-population/contract/license/match limits and performance envelope. The old numeric example coordinates are not surveyed or approved placement. |

Unanswered decisions block the feature paths they affect. They need not prevent reviewing this document or preparing separately approved read-only research/probes.

## 4. Monetary model and settlement

### 4.1 One authoritative gateway

All balances, holds, refunds, payouts, burn counters, result receipts and recoveries use the existing economy owner's unified validated persistence gateway. Gameplay modules must not create independent financial dynamic properties or save loops. Reserve funds from available coins only; pending earnings, job collateral and protected claims are not spendable.

The combined plan currently defines J as job liabilities only. **Proposed explicit extension, requiring integration review:**

```text
J_total = J_jobs + J_bounties + J_arena
C + J_total + L + B = 10R
L = L_unallocated + L_reserved + L_claims
```

Outlaw bonds are a typed subdivision of J_bounties. Unpaid combat winnings/refunds remain in their originating combat liability until credited once. They cannot be counted in both C and J, or represented as a second copy of a hold. Migrate every loader, checksum, validator, operation allowlist, aggregate, diagnostic, cap check and recovery path together; do not simply rename the existing jobs aggregate. Burned coins stay burned.

### 4.2 Fee rule and match amounts

For each collected integer combat fee F, serialized against all other fee and lottery operations:

```text
fund = min(F, max(0, 100 - Q))  # Q is unallocated next-prize funding
burn = F - fund
```

Use dedicated audit classifications for posting, tracking and arena fees. Reserved prizes and lottery claims are excluded from Q and cannot fund combat. Example Q=98, F=5: lottery receives 2, burn increases by 3.

| Mode | Stake/player | Total escrow | 10% fee | Total winner payout | Equal share per winning teammate |
|---|---:|---:|---:|---:|---:|
| 1v1 | 5 | 10 | 1 | 9 | 9 |
| 1v1 | 10 | 20 | 2 | 18 | 18 |
| 1v1 | 25 | 50 | 5 | 45 | 45 |
| 2v2 | 5 | 20 | 2 | 18 | 9 |
| 2v2 | 10 | 40 | 4 | 36 | 18 |
| 2v2 | 25 | 100 | 10 | 90 | 45 |

The table's equal team division describes the ordinary two-eligible-winner case; it remains a proposed baseline. The disconnected-teammate exception is confirmed: the remaining solo winner receives the entire team payout, respectively **18,36,90 coins** at the three 2v2 tiers, and the disconnected teammate receives zero. Do not deduct a second house fee or recompute the pot as a smaller 1v1: all four original stakes remain in the pot. Zero coins and zero positive Elo for the disconnected player are permanent result eligibility facts, not conditional on whether they reconnect before settlement.

Keep all stakes in J_arena during staging/active play; extract and route the house fee only when the approved decisive outcome commits. A five-minute/simultaneous-final-KO draw refunds all original stakes and charges zero fee, including no contribution to lottery or burn. Refunds remain distinct from forfeited winner shares. Other forfeit/void fee rules still need decisions. Posting fee is additional to reward: a 10-coin bounty costs 11 coins and escrows 10; a 100-coin bounty costs 110 and escrows 100. All intermediate allowed rewards are multiples of 10 and have exact integer fees.

### 4.3 The 50+50 Dual-Pool Bounty Model & Outlaw Resolution

1. **Zero Outlaw Account Seizure:**
   - At the five-kill Outlaw trigger, **zero money is seized** from the player's account (eliminating all Outlaw Bond math and financial holds on the target).
   - The trigger broadcasts a global Rampage announcement, giving the outlaw a fiery cosmetic aura and automatically staking the server's **50-Coin Civic Bounty**.

2. **The Dual-Pool Model (50 Civic + 50 Player = 100 Max):**
   - **Civic Pool (50 Coins):** The server's Game Bounty Pot ($B_{\text{pot}}$) stakes 50 coins on the Outlaw.
   - **Player Pool (Up to 50 Coins):** Contributing players can post additional bounties in multiples of 10 coins up to a player ceiling of 50 coins ($J_{\text{player}} \le 50$).
   - **Grand Total Ceiling:** Exactly **100 Coins** ($J_{\text{target}} \le 100$, equal to 20 Diamonds).
   - Each player contribution charges an exact 10% non-refundable tax (1 to 5 coins) routed through the 4-tier fee waterfall (Daily Lottery 50 -> Game Pot 50 -> Mega Jackpot 200 -> Burn).

3. **The 9:30 PM Survival Payoff & Refill Loop:**
   - **If the Outlaw SURVIVES until 9:30 PM America/Chicago time:**
     - The Outlaw wins **100% of the 50-Coin Civic Bounty** (50 coins) + **50% of player-posted bounties** (up to 25 coins) = **up to 75 coins total cash** credited to their bank account.
     - The remaining 50% of player bounties is refunded to the contributing posters.
     - The Game Bounty Pot ($B_{\text{pot}}$) drops to 0 and naturally **refills back to 50 Coins** as new combat fees flow in from Colosseum bouts and compass purchases.
   - **If a Hunter SLAYS the Outlaw before 9:30 PM:**
     - **The Hunter receives:** **100% of both pools** (up to **100 Coins** cash)!
     - **The Poster receives:** The outlaw's **Severed Player Head** (engraved with streak lore) for the Plaza Monument.
     - The Game Bounty Pot drops to 0 and naturally refills back to 50 Coins from subsequent combat fees.
   - **Event-Driven & Once Per Streak:** Each 5-kill streak is eligible for the civic pot once; surviving to subsequent days does not grant repeated free civic pots on the same streak.

4. **Self-Defense Incentive (Turn the Tables):**
   - If the huntee kills an active tracking hunter in the wilderness:
     - The huntee instantly heals **+3 Hearts** (baseline wanted perk, 0 killstreak required).
     - **Origin of 5-Coin Reward:** Transferred **directly from the defeated hunter's bank account** to the huntee (`min(5, hunter.balance)`). Zero coins are minted from thin air, and zero coins are deducted from the active bounty pool on the board.
     - The dead hunter's tracking compass breaks upon death.
     - **The bounty on the huntee remains 100% intact on the board** for subsequent hunters to pursue until 9:30 PM.

5. **Rollover & Cancellation Rules:**
   - Contracts posted before 8:30 PM expire at 9:30 PM that evening; contracts posted after 8:30 PM roll over to 9:30 PM the following calendar date.
   - Manual cancellation unlocks after a 4-hour lock period (refunds unclaimed principal, retains posting fee). Automatic 9:30 PM expiry operates independently of the manual cancellation lock.

### 4.4 Exactly-once operations

- Financial result identity binds account IDs, match/contract/episode IDs, revisions and server-owned combat evidence. Player names, forms, tags and arbitrary script events are not payment authority.
- Staging locks all stakes through an all-or-nothing validated operation, or an explicitly journaled resumable reservation protocol. Match activation follows successful reservation and readiness. Never leave one player's stake silently stranded.
- A frozen outcome commits fee allocation, winner claims/refunds, sanctioned-stat receipt and Outlaw transitions atomically, or through a reviewed durable protocol whose replay produces the same economic result. Presentation and physical return may finish later.
- Account-cap or offline recipients retain protected claims and receive bounded automatic retries; no lost winnings, new winner, duplicated credit or teller requirement. Reserve recipient headroom consistently with existing cap rules.
- Unknown/ambiguous publication fences the operation. Recovery never chooses both refund and payout. Never refund a stake after a committed win payout.
- Contract expiry/cancellation, tracker delivery and survivor maturity need the same durable operation identity. Failed delivery cannot charge twice; a stored claim must survive notification failure.

### 4.5 Approved evening expiry and cancellation

Player bounty contracts posted before 8:30 PM America/Chicago expire at 9:30 PM that calendar date; contracts posted after 8:30 PM expire at 9:30 PM the next calendar date. Exactly 8:30 PM awaits D6. Persist the calculated absolute deadline and local schedule date at successful posting. Use Chicago civil-time/DST conversion from the qualified shared scheduler, not a fixed UTC offset or Minecraft days.

Manual cancellation unlocks four hours after successful posting. Automatic expiry remains independent: a 7 PM contract expires at 9:30 PM, before its 11 PM cancellation unlock. At expiry or an approved cancellation, refund principal automatically through a protected claim; the collected posting fee is non-refundable, retaining its original lottery/burn allocation. Do not reverse burns, claw back lottery funding or refund a claimed bounty. Serialize kill, cancellation and expiry against the same contract revision; define deadline equality before launch.

Restart recovery processes the original expired liability once; it never silently extends/reopens a contract or charges the posting fee again. Offline/cap-blocked posters retain protected refunds. Outlaw Bonds use the same after-8:30-PM next-evening rollover; eligibility during offline/downtime remains D3. Lottery countdown remains at 9:59 PM and draw at 10 PM Chicago per its own approved plan. Bounty expiry does not freeze the lottery pot at 9:30 PM or require all combat liabilities to vanish before the lottery can run.

## 5. Colosseum runtime and zero-loss gate

### 5.1 State and admission

Proposed match states: `QUEUED → STAGING → ACTIVE → RESULT_PENDING → RESULT_COMMITTED → GG → RETURNING → CLOSED`, with explicit `CANCEL_PENDING/REFUND_PENDING` and `RECOVERY_BLOCKED` branches. Presentation may progress safely during settlement failure, but persistent returns/results remain independently recoverable; do not trap players for a failed ledger write.

Queue entries bind stable accounts, mode, stake, team invitation/acceptance and revision. Reject conflicting matches/queues and stale invitations; revalidate balance, location, dimension, account ownership and maintenance state on every form submission. All players consent to the displayed stake and rules. Solo-team pairing/preformed parties must not mix stake tiers.

An active 1v1 disconnect forfeits to the opponent without death or item loss. In 2v2, a disconnect marks only that participant eliminated; the remaining teammate can continue until the team has no active fighters. Reconnection never revives the participant in the same match. Store safe full-health plaza return independently of settlement. Team-wide simultaneous disconnects and disconnected-player Elo losses on a team defeat remain open; their exclusion from winnings and positive Elo is settled. Disconnect during queue/staging/GG is not automatically an active-match forfeit.

Persist the active-match disconnect marker before deciding winner eligibility, so reconnecting, offline settlement or a crash cannot restore a forfeited share. If the teammate wins alone, settle the full team purse to them and no positive Elo to the disconnected player. A normal knockout without disconnect is not this disconnection penalty. If that already-knocked-out player subsequently disconnects, the user's no-disconnected-winner rule must still be applied while the match is active. Eligibility changes after the result has frozen/committed need an explicit boundary rule; never retroactively claw back a committed payout based on a later logout.

### Draw resolution

Start a recorded match clock on transition to ACTIVE, excluding queue/staging and the GG return. A match exceeding five minutes, or simultaneous knockouts of both final opposing fighters, freezes a DRAW result rather than a winner. Persist original stake ownership and issue a protected full refund to every participant, including disconnected/offline accounts. House fee, lottery funding, burns and all Elo deltas are zero. Do not redistribute a disconnected player's draw refund as a winner share. Frozen/committed results cannot later be replaced by a late projectile or stale timeout callback.

Define five-minute clock behavior under lag/restart, exact timeout ordering against final damage, and a deterministic simultaneous-KO boundary before implementation. Evaluate all relevant same-boundary combat events before finalizing a decisive winner; first-callback order must not erase the requested simultaneous-KO draw. This does not by itself decide whether individual KOs in a drawn match count for Slayer/streak statistics; that remains an explicit scoring decision.

### 5.2 Knockout handling

1. In pre-damage callbacks, identify registered active participants, attacker/team and damage cause using server-owned state. Cancel teammate/outsider damage according to the approved arena rules.
2. Determine knockout using **qualified** damage/health semantics, including armor, absorption, resistance and totems. Do not assume raw event damage is final health damage.
3. Cancel qualifying damage and synchronously mark the participant as eliminated in bounded in-memory state. Every subsequent callback consults that state, closing the gap before deferred effects. Do not write the world/ledger directly inside a restricted callback.
4. Perform health restoration, equipment-safe effects and positioning only in a qualified writable callback. Revalidate the Player/session before use. A decorative 1-HP interval, resistance amplifier or pose is not a safety mechanism.
5. In 2v2, one knockout removes only that fighter from play; it does not heal/reset the remaining fighters. Define a safe eliminated-player position and prevent their attacks/re-entry while their teammate continues. Decide final simultaneous-KO handling at a deterministic resolution boundary (D10).
6. At final result, protect and restore all participants, start the six-second GG phase, show a consistent countdown, then return to validated safe plaza locations. Failed teleport retains a retry record and safety protection; a disconnected participant gets safe login recovery. Cosmetic fireworks must not deal damage.

### 5.3 Zero loss means more than cancelling a final hit

Prove retention of every native item and component, equipment durability, enchantments, offhand, XP and the agreed treatment of consumables, drops/pickups and pre-existing effects. Cancelled lethal damage alone does not prevent wear earlier in the match. Health restoration alone does not restore equipment or prevent fire/poison/void damage.

Prototype personal-gear preservation and any native custody/equipment alternative in disposable BDS. A fallback kit changes player experience and needs D14 approval. Never reconstruct irreplaceable equipment from a lossy JSON summary or duplicate snapshots into player inventory. Coordinate any custody with the existing native inventory gateway.

Arena admission remains disabled if the selected design cannot prove zero item loss, no degradation, no arena death/grave, no duplication and safe restart/return under every supported damage class. No production “best effort” downgrade of the promise.

## 6. Bounties, tracking and disconnects

### 6.1 Contract lifecycle and attribution

Separate player contracts, accepted hunt licenses, Outlaw episodes, combat evidence and payout claims. Suggested funded-contract states are `FUNDED → CLAIM_PENDING → PAID`, plus approved `CANCEL/EXPIRE → REFUND_PENDING → REFUNDED` and `RECOVERY_BLOCKED` branches. D6 defines availability of cancellation/expiry and D8 defines claimant eligibility.

Multiple posters contribute to a displayed per-target pool capped at 100 coins, with original principal, poster, fee receipt and deadline retained per contribution. Reserve/check target aggregate and poster funds in the same serialized operation; stale forms and simultaneous contributors cannot exceed the cap. Partial acceptance of an oversized contribution is not authorized: show a fresh valid amount before charging. Cancellation/expiry removes only that contributor's unclaimed principal. Define a claim snapshot so concurrent additions cannot be accidentally paid twice or captured by an older kill.

An arena KO or arena forfeit never pays any player-contract or Outlaw bounty. Require server-owned wilderness combat evidence, registered safe-zone boundaries and current contract entitlement; checking a single player's current location after an event is insufficient. Test projectiles across zone borders, late damage from an arena bout, teleports and stale combat tags. Domain separation blocks one farming route; it is not a guarantee against cooperating wilderness accounts.

Reject self-funded/self-claimed exploits in the proposed rule set, but do not represent an identity check as proof of anti-alt protection. Define repeated-pair rewards and eligibility before launch. Deduplicate real death, disconnect and late projectile events against one outcome. Environmental/suicide/assist cases cannot invent a payable hunter. Preserve poster ownership and refund destination independently of mutable display names.

### 6.2 Hunter and Huntee Abilities & Tracking

#### 🏹 Hunter Abilities
1. **Compass Tracking (2 Coins):**
   - The Lodestone Tracker Compass updates every 30 seconds pointing toward the target's general area across the 2048 x 2048 border.
   - **⚡ Radar Overdrive (At 7+ Kills):** For targets on a 7+ killstreak, compass tracking updates accelerate to **every 5 seconds** (near real-time tracking) to assist hunters in coordinating to stop the Outlaw before Ascension.
   - If arbitrary native compass retargeting cannot work without physical blocks, HUD action-bar tracking while holding the tracker compass is the approved fallback (`🧭 Target: ~350m North-East (Dark Forest)`).
2. **Silent Stalker:**
   - Footstep sounds and block-vibration cues are completely silenced when the hunter is within 100 blocks of their contracted target.
3. **Executioner Sense:**
   - The contracted target emits a faint red particle blood trail whenever their health drops below 4 hearts (critical HP).

#### 🛡️ Huntee (Wanted Target) Abilities
1. **Heartbeat Warning:**
   - Evaluated within 150 blocks of an active tracking hunter. The huntee hears a pulsing heartbeat audio cue (`note.bass` rhythm) and receives the action bar alert:
     `§c"You feel eyes watching you... a hunter is near."`
2. **Adrenaline Dash:**
   - The first time the huntee takes damage from a hunter, they receive a **5-second burst of Speed II** (with a 2-minute cooldown) to maneuver or escape.
3. **Turn the Tables (Counter-Kill Defense):**
   - If the huntee kills an active tracking hunter:
     - The huntee instantly heals **+3 Hearts** (baseline wanted perk, 0 killstreak required).
     - The huntee receives **5 Coins** transferred directly from the defeated hunter's bank account (`min(5, hunter.balance)`). Zero coins are minted and the bounty pool is untouched.
     - The dead hunter's tracking compass breaks.
     - **The bounty on the huntee remains 100% intact on the board** for other hunters to pursue until 9:30 PM.

### 6.3 Combat logging and graves

Ten-second wilderness tags require a valid damaging interaction and approved hunter attribution. Track session, combat context, attacker, last valid damage, expiry and last safely observed dimension/location. Do not tag merely for carrying a compass or standing near a target. Define reciprocal hits, multiple attackers and expiry ordering under D5/D8. Arena disconnect elimination/forfeit is an arena state transition and does not depend on a wilderness combat tag.

The pinned pre-leave callback is restricted; the post-leave callback has no usable Player inventory. **Never create a copied-inventory grave at logout while the original saved inventory remains with the player.** A pre-disconnect location sample is not proof of native item custody or an exact last-tick logout coordinate.

Existing GraveStones processing runs from actual `entityDie` and moves native inventory/equipment into a grave; integrate with that ownership/custody flow rather than writing a competing grave implementation. A real death's grave and a disconnect consequence must share deduplication evidence. Safe-placement protections may require a nearby grave rather than an unsafe/blocked exact logout spot.

Qualification must establish whether any immediate penalty/death/native transfer is actually supportable. If it fails, seek approval for a financial forfeit and/or persisted reconnect consequence; do not silently implement a different penalty. A server-wide restart/crash must not be treated as proof that every tagged account intentionally fled. Keep arena zero-loss recovery separate from wilderness death handling.

## 7. Statistics and prestige

- Consume unique committed sanctioned-result receipts; wilderness kills without the approved bounty qualification do not increase the Slayer score. A qualifying bounty kill or credited arena KO increments the attacker's current streak by one. Count each defeated participant once in 2v2; assists, team-win and forfeit KO attribution await D8/D12. Duplicate settlement/recovery cannot increment stats twice.
- Sanctioned combat alone is not a complete anti-farming system. Implement only the anti-collusion limits approved under D8; make eligibility visible before staking/hunting.
- Cumulative Killstreak Perks & Ascension:
  - **3–4 Kills:** Speed I (5s) + full hunger on kill.
  - **5–6 Kills:** Permanent Speed I + Night Vision + Flame Strikes (2.5s burn on hit) + 2 Golden Absorption Hearts on kill (+ hunger refill).
  - **7–9 Kills:** Thunderclap Crits (1.5s Slowness I on jump crits) + Phoenix Defiance (strictly one-time-per-streak lifeline: 5-block shockwave + heals 4 hearts + Speed II for 4s + temple gong) + Hunter Radar accelerates to 5-second updates.
  - **10 Kills (Gladiator Ascension):** Completing a 10-kill streak immediately awards a **200-Coin Ascension Jackpot** (20 Diamonds) credited to the player's bank account (funded from active bounty escrow + Game Pot reserves); broadcast: `§6[ASCENSION] <Player> has achieved a 10-Kill Gladiator Ascension!`; active streak, powers, and bounties gracefully reset to 0.
- Reset current streak to zero on arena knockout, wilderness PvP death, tagged wilderness disconnect execution and all wilderness PvE deaths (including mobs/fall/lava/drowning/void). Retain `killStreakBest` permanently using the maximum previously committed value. PvE death does not create a bounty claimant; reset and financial bond disposition are separate decisions. A streak reset cannot silently refund/cancel a funded contract or bond.
- Use the existing authoritative verified wealth ranking, including approved funded-job treatment and offline eligibility. Combat collateral treatment awaits D13. Never substitute online-only available balances or count an escrow both as cash and a separate asset.
- Slayer/richest ties must be represented honestly. A single displayed crown holder needs an explicit tie policy; do not choose a new economic ranking through a cosmetic tie-breaker.
- Nameplates/chat formatting compose with existing vendor naming/chat, sanitize display names and avoid duplicated chat broadcasts. Do not overwrite stable player identity. Qualify crown glyphs, colors and particle/sound IDs on actual clients; exact golden/emerald effects remain visual acceptance targets, not verified IDs.
- Bound particle work by visible players and configured budgets; refresh standings on committed changes, not full-ledger scans every tick. Dethrone alerts coalesce change bursts and do not replay on every reconnect/restart.

### Glory Elo calculation (Colosseum Arena Exclusivity)

Glory Elo is **100% exclusive to rated 1v1 and 2v2 Colosseum Arena matches**. Slaying targets in open-world wilderness bounty hunts awards coins, heads, and killstreak progression, but **never alters Glory Elo** (0 Elo awarded, 0 Elo deducted). This guarantees that gladiatorial ranking measures structured duel skill without wilderness third-partying or ambush interference.

For a decisive 1v1 result, use pre-match frozen winner rating Rw and loser rating Rl:

```text
Ew = 1 / (1 + 10 ** ((Rl - Rw) / 400))
d = round(32 * (1 - Ew))
winnerAfter = Rw + d
loserAfter = max(500, Rl - d)
```

Every rated player starts at 1,000. The exact round-tie convention still needs D12; do not use different Python/JavaScript rounding silently. Equal 1,000 ratings give d=16: winner 1,016, loser 984. A 1,200-rated winner against 1,000 gets d=8; a 1,000-rated winner against 1,200 gets d=24. Equal 500 ratings give winner 516 and loser 500. This last case intentionally adds 16 total rating points under the user's floor decision; Elo points are prestige, not currency, and never enter bank backing.

For 2v2, compute each team's exact arithmetic mean from frozen participant ratings, calculate the same nominal d using the winning team's expectation, then add d to each eligible winner and subtract d from each eligible loser with individual 500 floors. No intermediate team-average rounding; teammates can have different actual losses when floors apply. A disconnected teammate gets **no positive Elo delta**, even if their teammate wins. A solo-winning teammate still uses the original frozen 2v2 rating calculation; only the purse is explicitly doubled, not Elo. Draws apply zero Elo to everyone. Rating is once per final rated match, not once per individual KO. Persist before/after ratings, disconnect eligibility, formula version and match result identity; replay cannot apply deltas twice. Disconnected-player loss on a team defeat and other forfeit rating rules remain D12 decisions. Do not silently add decay, separate queues or rating-based matchmaking.

The confirmed non-zero-sum floor permits repeated opponents at 500 to generate winner points without further rating loss. Keep that intended arithmetic; address any undesired farming through separately approved opponent/participation rules, not by secretly changing winner deltas. Validate finite integer participant ratings and formula outputs. The independent arithmetic receipt is [ELO_ARITHMETIC.json](ELO_ARITHMETIC.json); it verifies examples, not gameplay implementation.

## 8. Placement, files and ownership

The source structures' dimensions are verified; pit bounds, gates, offsets and returns are not. Remove the old `(0,64,0)` deployment default and conflicting “Z-10”/`-12` board offsets. Proposed `config/colosseum_config.json` must define a commissioned dimension/origin/rotation, local versus world coordinates, validated arena/staging/eliminated/GG bounds, team spawns, plaza returns, terminal and spectator boundaries. Reject missing/uncommissioned config. Transform all points consistently when rotated; inspect collisions, headroom and world-border/claim/bank exclusion.

Package assets under an explicit behavior-pack namespace and verify the resulting structure identifiers in disposable BDS. Root `structures/` alone does not make `/structure load arena_colosseum` available in the pack. Protect frames/lectern from theft, griefing and forged terminal interactions. Player-specific heads/skins and eight-frame overflow behavior require a supported display design; the form remains authoritative.

All paths below are proposed under `server-addons/economy/`, except source assets. Exact writable files must be frozen before worker dispatch to avoid current economy work.

| Assignment | Proposed files/responsibility | Dependencies / complexity |
|---|---|---|
| A: financial core owner | `src/core/{types,storage,ledger,engine,fee_policy}.ts`, proposed `combat_escrow.ts`/`bounty_engine.ts`, migrations/validators and `tests/core/*_test.ts` | Existing storage gate, D1–D10/D13 as applicable; high risk. Sole owner of monetary contracts. |
| B: arena/custody adapter | Proposed `src/runtime/{colosseum_runtime,combat_logger}.ts`, pure `src/gameplay/colosseum_engine.ts`, focused runtime/gameplay tests | API/no-loss proof and frozen A interfaces; high risk. Native custody cooperation requires explicit non-overlapping ownership. |
| C: tracker/terminal/prestige | Proposed `src/gameplay/{bounty_tracker,combat_forms,slayer_leaderboard}.ts`, existing HUD/chat/leaderboard integration and `tests/gameplay/*_test.ts` | D8/D11–D14 and frozen adapters/gateway; medium/high. No direct financial writes. |
| D: assets/config/qualification | Source `structures/{arena_colosseum,bounty_board_monument}.mcstructure`, generator/converter only if needed, config, pack copies, `tools/bedrock/*_probe.js`, `tests/packaging/*_test.py` | Commissioned geometry and pinned runtime; medium. Shares native test lock/budget with existing work. |

These are responsibility boundaries, not active implementation assignments. Use at most four workers total, respecting already-running tasks. Existing A–E bank ownership takes precedence until explicitly reconciled. Shared files/startup wiring are integrated serially by one declared owner.

Tests belong in the existing package suites. The original root `tests/*_test.mjs` proposal does not match the existing gameplay `_test.ts` discovery. Wire any new runner explicitly instead of assuming automatic discovery. Config JSON must be validated and bundled/loaded through a supported startup path, not filesystem reads from BDS scripts.

## 9. Execution order and approval gates

1. **Requirements closure and plan approval:** obtain D3–D15 decisions for launch scope, resolve critique, approve the resulting implementation plan and ownership. This review request alone does not authorize development.
2. **Qualification preparation:** separately approved bounded disposable probes may test APIs, no-loss handling, native compass feasibility, disconnect behavior, structure placement and client glyphs without touching production financial state. Share existing locks and experiment budgets; do not repeat unbounded tests.
3. **Financial foundation:** verify current independent COW/persistence acceptance, then integrate typed combat liabilities, migrations, claims, capped fee routing and Outlaw accounting through A's gateway. No second persistence architecture.
4. **Arena:** implement admission/stakes and 1v1 first, then 2v2 elimination/order/recovery, zero-wear proof, six-second GG and safe return. Financial outcome and physical player recovery remain independently retryable.
5. **Bounties/Outlaw/tracker:** implement approved contract lifecycle/attribution, funded or zero-balance Outlaw episodes, survival accounting and qualification-approved tracking. Enable disconnect consequences only after D5 and inventory-safety proof.
6. **Statistics/UI/prestige:** integrate authoritative result consumers, the defined Elo parameters and approved remaining rating rules, wealth/crown presentation, terminal interaction, capped warnings/particles and user-visible fees/payouts. Undefined draw/forfeit rating paths remain gated by D12.
7. **Integrated optimization and release qualification:** measure the combined combat plus existing bank workload, fix failures, rerun affected regressions, verify package/restore/rollback and real-client behavior. Live deployment/placement requires its own concrete release review.

Probes/assets and pure-domain design can be independent once their scope is approved. Financial schema integration is serialized; runtime/UI depend on frozen typed contracts. No calendar estimate or remaining-quota estimate is asserted; runtime/native custody/recovery dominate resource needs.

## 10. Acceptance and verification

| Area | Required evidence |
|---|---|
| Money | Every mutation preserves C+J_total+L+B=10R; fee pots 0/98/99/100 and concurrent fills; no protected lottery withdrawal; no fractional coins; bounty/arena/Outlaw claims counted once. |
| Outlaw | Zero money seized from player accounts (no bond deductions); 100-coin aggregate target cap strictly enforced; global Rampage announcement at 5 kills; 9:30 PM Chicago survival settlement (50% cash payout to outlaw, 50% refund to posters, non-refundable posting fees retained); kill before 9:30 PM awards 100% cash bounty to hunter and severed player head to poster; Turn the Tables 5-coin reward transferred from defeated hunter to huntee (+3 Hearts heal). |
| Contracts | Approved stacking/caps/offline rules; before/at/after 8:30 PM and 9:30 PM Chicago, DST/UTC day crossings and restart after expiry; four-hour cancellation boundary and expiry before unlock; stale forms, self/repeated-pair cases, projectile/environment/assist attribution and competing hunters; no duplicate kill/cancel/expiry payout or posting-fee reversal. |
| Arena | All six wager rows; solo 2v2 clutch pays 18/36/90 to remaining winner and zero to disconnected player; no extra fee, stake loss or Elo bonus; disconnect/reconnect/late-settlement replay; partial reservations and other approved voids; over-five-minute and simultaneous-final-KO draws refund all original stakes with zero fee/burn/lottery/Elo, including offline accounts; original outcome cannot settle twice. |
| No loss | Native before/after equipment/inventory/XP evidence; durability/enchantments/offhand; armor/absorption/totems, melee/projectiles/thorns, repeated same-tick hits, potions/fire/fall/void and every admitted cause. No arena death/grave, duplicated items or unsafe return. |
| Recovery | Crash/fault injection at intent/publication/disconnect-marker/outcome/fee/claim/refund/GG/teleport boundaries; safe login handling; evidence fencing; offline/cap-blocked payout retry; no refund after paid win and no restored disconnected-winner entitlement. Preserve originals through migration and paired-backup restore. |
| Tracker | Qualified native behavior or already-approved held-compass action-bar fallback; direction/coarse distance/verified target biome, no world block entities, 30-second schedule under lag, approximation/privacy, 150-block warning boundary/cooldown, unequip/HUD priority, offline/cross-dimension targets, stale entitlement, delivery failure and multi-hunter coalescing. |
| Prestige/Elo | Sanctioned receipt deduplication; streak resets for arena/PvP/PvE/tagged disconnect and permanent best; Elo equal/favored/upset/floor cases, exact-average teams, independent floor clamping, zero draw deltas and no disconnected winner gains; no doubling solo winner Elo; other approved forfeits/replay; verified wealth including offline accounts; chat/vendor coexistence, glyphs/effect colors and bounded alerts/particles. |
| Assets/clients | Source-to-pack hashes/namespace load, current block states/collision/frame/lectern interactions, actual mobile/console/PC HUD and input qualification, protected display items and surveyed safe geometry. Native BDS cannot prove client rendering or voice integration. |
| Performance | Combined bank/combat population and churn envelope frozen before measurement. Record p50/p95/max transaction time, tick impact, bytes/shards, work queues and particle/tracker costs. Preserve existing synchronous p95≤25ms/max≤50ms, notification p95≤10ms and zero-watchdog gates; add agreed combat limits before benchmarking. |

Existing entry points from the economy package: `node tools/check.mjs typecheck`, `node tools/check.mjs test`, `node tools/check.mjs build`, `node tools/check.mjs validate:pack`, and release-stage package/dist checks. New core/gameplay tests must actually be discovered. Run relevant compatibility/grave and existing bank regressions; no “100% pass” claim from a subset, mocks alone or omitted native/client cases. Use prepared pinned dependencies and explicit approved worker wrappers at implementation time.

**This document review verifies source facts and asset structure only. It does not claim that combat code, native probes, bank regressions or client qualification have passed.** Release requires recorded independent evidence and resolved launch decisions.

## 11. API evidence

Microsoft documents [EntityHurtBeforeEvent cancellation](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/entityhurtbeforeevent?view=minecraft-bedrock-experimental) and the [restricted pre-hurt callback](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/entityhurtbeforeeventsignal?view=minecraft-bedrock-experimental). [PlayerLeaveBeforeEvent](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/playerleavebeforeevent?view=minecraft-bedrock-experimental) supplies a Player, and its [callback is restricted](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/playerleavebeforeeventsignal?view=minecraft-bedrock-experimental); [PlayerLeaveAfterEvent](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/playerleaveafterevent?view=minecraft-bedrock-stable) supplies ID/name. These references agree with the inspected installed declarations on these points. Runtime behavior and no-loss guarantees still require pinned native qualification.
