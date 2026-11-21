# Complete Gemini implementation handoff: economy expansion, Colosseum, bounties, powers and lotteries

Revision: 2026-10-25, America/Los_Angeles. Status: audited implementation proposal; unresolved decisions below are gates, not defaults or approval. This handoff contains the whole requested expansion and its integration obligations. It does not authorize live deployment or silently replace unrelated bank work.

## 1. Scope and authority

Implement the expanded source's Colosseum, bounty board, Slayer standings, Glory Elo, hunter/target abilities, cumulative streak powers, civic/player bounty pools, daily lottery, Mega jackpot and common fee routing. Preserve the existing banking, market stalls, Special Requests, storage columns, cards, vendor bridges, map and lottery presentation contracts except for explicitly approved policy replacements.

Latest expanded source: `EXPANDED_MASTER_SOURCE_UPDATE.md`, SHA-256 `8f89297c7af84c6c4f9d399010cc2a110c58f48209316777e76ac9fb4b8f539a`. The first snapshot `EXPANDED_MASTER_SOURCE.md` is preserved for audit history. This revision corrects that source's accounting, technical claims, concurrency and recovery gaps. It preserves the latest explicit chat decisions on disconnects, draw refunds, integer bounty fees and HUD fallback.

Latest confirmed policy supersedes the earlier fee waterfall, partial civic top-ups, separate Ascension reserve and daily Mega postponement: one diamond-backed Royal Event Treasury funds civic50, wilderness Ascension200 and Mega200; an organic Daily Lottery receives eligible fees except Saturdays. Arena outcomes never increment/reset wilderness streaks or trigger Ascension. Saturday Mega quorum failure cancels/refunds the round; Saturday Daily and its ticket sales are disabled.

## 2. Remaining decisions and confirmed boundaries

- Treasury seed proposal is10,000coins backed by1,000diamonds. A larger seed was discussed but no replacement amount selected. Reconcile whether earlier10diamondgenesis is superseded or additional; never issue twice for the same backing. A finite treasury requires monitoring and actual replenishment, not an unlimited guarantee.
- Civic bounties reserve50 immediately per eligible five-kill wilderness streak; no partial funding/top-up queue. Ascension base reward is200 from Treasury and requires a wilderness bounty kill. Clarify final ownership/disposition of the ascender's own player bounty contributions on retirement; do not import an unconfirmed arena Ascension or sweep from another target.
- Mega weekly round: Sunday00:00 through Saturday21:59 Chicago ticket sales,200prize,10/ticket,max3/account/round, quorum3. At Saturday22:00, draw if qualified, otherwise cancel and refund all tickets. No quorum-based postponement or midweek retries. Define exact sales-close second in configuration (recommended22:00 exclusive, covering the21:59minute).
- Daily: Sunday–Friday22:00, variable funded prize up to100,5/ticket,max2/account/day, quorum2. No Saturday draw or ticket sales. Preserve carried-over funding/entries and protected claims separately; Saturday does not erase them. Exact carryover cap and ownership of fees collected after22:00 need a consistent round/date rule before implementation.
- Saturday is the Mega funding-routing day,00:00inclusive to nextSunday00:00exclusive in America/Chicago, regardless of eventual quorum. Eligible commercial fees otherwise routed to Daily instead replenish Treasury, including after22:00. Mega tickets replenish Treasury subject to full-refund protection.
- Remaining gameplay decisions: contributor deadlines/expiry/disposition, trophy recipients, attribution/anti-farming, counter-kill credit, tracker approximation, ties/rounding and unsupported API alternatives. Previously confirmed arena statistical separation and disconnected-loser Elo loss must not be reopened.

## 3. Verified baseline and qualification gates

Production `src/core/storage.ts` remains schema 2. `src/core/fee_policy.ts` still implements100 daily funding, five daily-round tickets and burned tickets. The financial COW performance gate is recorded closed. Recheck live evidence before integration; no stale handoff result counts as a passed gate.

Use the repository's pinned development packages: server `2.11.0-beta.1.26.50-stable`, UI `2.3.0-beta.1.26.50-stable`; manifests declare server `2.11.0-beta`, UI `2.3.0-beta`, minimum engine1.26.50. Record the actual BDS executable/build and enabled experiments in probe receipts; minimum manifest version is not server proof. Coordinate the next schema version with the existing financial-core owner.

The source structures parse as 43×27×43 and 11×9×5, with valid layer/index lengths; the board contains 8 frames and 1 lectern. Neither currently appears under the economy BP structures folder. Asset packaging and native/client validation remain incomplete. Preserve source hashes; remove fabricated completion labels and unsurveyed `(0,64,0)` placement defaults.

Pinned SDK declares cancellable pre-hurt events and pre-leave events, with restricted callbacks. Defer health, effects, inventory, teleport and persistence mutations to valid writable contexts. A cancelled damage event does not prove zero wear or safe logout inventory transfer. `Dimension.getBiome` is declared, but fails for unloaded/out-of-bounds locations; qualify it in BDS. No arbitrary compass-target API or selective footstep/vibration suppression has been established by this audit.

## 4. Royal Treasury, accounting and replenishment

One authoritative financial gateway/root; no parallel gameplay money store. All coins are safe nonnegative integers. Define:

```
C + J_jobs + J_arena + J_bounty + L_daily + L_mega + T_royal + B = 10R
L_daily = dailyFunding + dailyReserved + dailyClaims
L_mega = megaReservedPrize + megaPrizeClaims + megaRefundLiabilities
T_royal = freeTreasury + reservedAscension + ascensionClaims
```

C includes available/pending account balances once. B is cumulative burns, never spendable. Each transfer moves liability between categories without duplicating it. Civic reservation transfers Treasury→J_bounty; Mega prize reservation transfers Treasury→L_mega; Ascension reserves/claims belong to Treasury until credited. Claims are included in totals even when offline/cap-blocked. Player-ranked wealth, circulating balances, public reserves, protected liabilities and burned backing are distinct displays; do not call public Treasury player wealth or count player escrow twice.

Proposed Treasury seed10,000coins requires1,000verified diamonds, one-time audited issuance. Seed size beyond10,000remains unselected. Reconcile older genesis allocations explicitly and preserve preexisting issued coins/claims/burns. No arbitrary balance edit or duplicate minting. Legacy commitments must migrate without silently cutting prizes or erasing paid entries.

Eligible fees include existing collected withdrawal/sales/opening/upgrades/request upgrades, arena house fees, bounty taxes and tracker licenses. Retain exact market-tax carry. Ordinary transfers/deposits/net proceeds/rewards are not new fee streams.

On Sunday–Friday, eligible fees and valid Daily ticket payments fill the approved current Daily funding allocation up to100; excess burns. On Saturday, those eligible commercial fees go entirely to free Treasury; no Daily allocation or Daily-overflow burn branch for those fees. Saturday Daily sales reject before charging. Mega ticket payments always replenish Treasury, but remain fully refund-protected until their round's quorum result. Route by persisted transaction commit date in Chicago; replay cannot reroute the same payment when the calendar changes. Existing funded Daily carryover/claims are never diverted to Treasury.

For Mega refunds, reserve an amount equal to every accepted ticket payment. Suggested accounting: credit Treasury receipt then immediately transfer the refundable amount to megaRefundLiabilities in the same transaction, net leaving it unavailable to unrelated events. At a successful draw, release this refundable liability into free Treasury. At cancellation, convert it to poster/account refund claims and credit once. An equivalent Treasury-backed reservation is acceptable only if it protects the entire refundable amount independently of the200prize. Never spend refundable receipts and assume the prize reserve can cover them: ticket refunds can exceed200.

Before opening a Mega round, protect its200prize from unrelated events. On quorum failure, release only that round's unspent prize to Treasury and refund every ticket at full purchase price, including offline/cap-blocked buyers. No fee retention. On success, preserve winner claim and release ticket refund protection; never reroll. Refunds are not new fee sources and cannot be taxed/burned.

Replenishment approved: administrator deposits real additional diamonds via a scoped authenticated native-custody operation. Credit10 Treasury coins per verified diamond and increase R consistently. Persist intent, native transfer proof and final receipt; crash/retry cannot lose diamonds or credit twice. Never count the same deposited diamonds as personal-bank and Treasury backing. Record actor, amount, time,operationID,deltaR/Treasury and immutable result; protect against forged scripts/UI events.

Monitor free Treasury separately from promised rewards and refundable ticket liabilities. Alert administrators at configured low-water thresholds and forecast consumption from measured event rates; no unsupported 'effectively infinite' claim. Reserve committed rewards before effects. If an unanticipated shortfall occurs, fence unsafe financial publication and report the breach; do not silently mint or promise an unfunded IOU. Guarantee coverage through actual backing and a funded eligibility/commitment envelope, without resetting player streaks merely for low funding. Operational shortage handling still needs to preserve the user's no-shortfall objective honestly.

## 5. Lottery schedules and automatic/public rewards

Mega tickets are sold all week starting Sunday00:00Chicago, price10,max3/account/round; prize200 reserved from Treasury. Sales cover Saturday21:59minute and close before the22:00decision, with exact boundary frozen before code. At22:00 quorum>=3distinct accounts: close admissions, freeze entries, choose an unbiased winner once, persist winner evidence/claim and credit automatically. Quorum<3: CANCELLED, full automatic refunds, release prize reservation; never postpone that round. New Sunday starts a distinct weekly round with fresh limits. Tickets do not roll to the next week after cancellation.

Daily tickets cost5,max2/account/Chicago day; variable actual funded prize, cap100, quorum2. Draw Sunday–Friday22:00. Saturday has no Daily draw and sales are disabled. Existing waiting Daily entries/funds survive Saturday. At insufficient quorum preserve paid entries and funds for the next eligible opportunity; never zero them at midnight. Separate new-date funding from protected/carryover liabilities and define the aggregate current-round cap so multi-day carryover cannot silently exceed the100prize or destroy money. Do not fabricate a fixed prize if actual funding is less.

Chicago civil dates govern routing/limits/deadlines; test DST, UTC boundaries and clock correction. A round's committed winner/cancellation recovers on restart using its original identity, never a new draw. No system can execute while BDS is stopped: qualify outage recovery and report actual delayed execution without silently moving weekly policy. Keep successful financial outcomes independent from announcements.

Bounty rewards, wilderness Ascension and lottery jackpots automatically credit available bank balances; no claim command/teller/chest required. Offline eligible accounts are paid too. Balance-cap/storage ambiguity preserves backed claims, retries safely and displays pending status instead of pretending payment occurred. Refunds use the same protected path.

Public announcements are REQUIRED for verified bounty payouts, Ascension and Daily/Mega winners. Broadcast sanitized display names, reward type and actual awarded amount; bounty announcement may name the defeated target. Do not publish account IDs, exact hunting coordinates, remaining personal balances or private financial breakdowns. Differentiate award recorded/payment pending from successfully credited; never announce a second reward when retrying delivery. Provide a private receipt and next-login notice where needed.

Use restrained sounds/particles for bounty claims, celebratory Ascension effects, and harmless jackpot fireworks at commissioned Bank/Colosseum celebration points. No explosion/fire/damage/block changes or force-loading offline players. Respect dimension/audience, effect budgets and HUD priority. Persist reward/notification IDs, separate delivery state from money state and test failure/retry; cosmetic failures cannot repay rewards or prevent settlement. Do not promise exactly-once external chat delivery across an ambiguous server crash; suppress repeats where receipt evidence allows.

## 6. Player and civic bounties

Requested dual pool: maximum 50 player-funded principal per target plus maximum 50 assigned civic principal =100 total. Individual player contributions10/20/30/40/50, with additional exact1/2/3/4/5 fee. No Outlaw account seizure under the expanded model. Serialize all contributors, cap checks and assignments; reject overflow before debit rather than silently splitting a requested amount.

Each contribution retains poster account, principal, collected fee, posting time, cancellation unlock, expiry and revision. Preserve frozen claim snapshots. Board pooling does not erase ownership/deadlines. User-visible confirmation states survival risk: at approved survival settlement, half of each eligible contribution pays the target and half returns to its poster;10-coin principal becomes5+5. Fees remain in their original date-aware Daily/Treasury/burn destinations. Full civic hold pays the surviving target. Maximum combined survival payout is75 for civic 50+players 50; claim payout to a valid hunter is100. Only committed funded amounts are payable.

Contract/episode timing uses America/Chicago 21:30; after 20:30 rolls to next day, before 20:30 uses same day. Exactly 20:30 equality remains an explicit attribution decision. Persist deadlines once; additions/restarts cannot silently extend them. Four-hour poster cancellation unlock is independent of expiry:19:00 posting expires 21:30 before 23:00 unlock. Cancellation refunds that unclaimed contribution fully and retains its fee. Expiry/cancellation/kill/Ascension compete on the same financial revision; only one outcome can own each coin.

Five-streak activation reserves a full50 from Royal Treasury immediately and once per qualifying wilderness streak. Partial stakes/top-ups are superseded. At wilderness streak reset, PvE death or Ascension, use the explicitly approved hold-disposition rules. Arena KOs do not reset wilderness streaks or settle their bounty holds. Never clear bounty records merely because powers reset. No refund/payout from future income until it is actually funded. Pay actual accumulated civic funds, not an assumed 50; 75/100 survival/hunt totals are maxima.

Valid bounty fulfillment requires registered wilderness combat outside all protected zones, active funded entitlement and server-owned attribution. Arena KOs/forfeits never fulfill player or civic bounties; wilderness never changes Glory Elo. Check damage provenance, target and hunter dimensions, cross-boundary projectiles, self/environmental kills, expiry and duplicate events. One death may settle its eligible contributions once; number of posters does not multiply Slayer credit.

## 7. Hunter and wanted-target abilities

Tracking license costs2 through the date-aware fee router and binds server-side hunter/target entitlement. Deliver idempotently; item duplication/lore editing cannot create another entitlement. Normal target sampling30 seconds; at target streak 7–9 accelerate to5 seconds, reverting on reset/expiry. Approved fallback: held compass HUD such as `🧭 Target: ~350m North-East (Dark Forest)`, with no world block entities. Native needle behavior is optional only if qualified arbitrary block-free targeting exists.

Choose explicit spatial approximation and age indication; use verified target biome and localized display names. Unknown/offline/different-dimension targets show unavailable status, not false coordinates. Stop on unequip/invalid license; share HUD priority with bank/graves. Actual mobile/console/PC verification is required before reliability claims.

Silent Stalker intends suppression of footsteps and movement vibrations within100 blocks of the licensed target. Audio and sculk vibrations are separate systems. Prove selective suppression without globally muting other players or disguising the requirement as sneak/invisibility. If unsupported, report the exact limitation and obtain an approved replacement; do not claim completion.

Executioner Sense: requested faint red trail below 4 hearts (8 health points). Define entitled viewers, duration, occlusion/privacy and whether temporary absorption counts. Client-selective rendering must be proved; do not silently reveal targets to the whole server.

Heartbeat: licensed hunter enters a 150-block radius; coalesce multiple hunters and rate-limit warning/audio. Warning alone does not combat-tag. Adrenaline: valid hunter damage gives Speed II for 5 seconds,120-second cooldown persisted against relog abuse; blocked/teammate/zero-damage events do not qualify. Effect stacking uses the shared power policy.

Turn the Tables: a wanted target killing its valid active hunter heals up to +3 hearts (6 health points, capped at maximum) and transfers min(5,hunter available coins) to the target through the gateway. Pending earnings/escrow are not seized; announce actual payment. Preserve the wanted bounty unchanged. Debit once per verified result; recipient-cap failures become protected transfer claims after a committed debit. Revoke that hunter's license server-side before cosmetic compass removal, including offline/grave/container cases. No duplicate bounty payout or Elo. Counter-kill Slayer/streak eligibility remains an explicit attribution decision; do not silently add an extra sanctioned category.

## 8. Streak powers and Ascension

Only committed eligible wilderness bounty kills increment Slayer kills and the wilderness streak, subject to approved attribution. Arena wins, losses and knockouts are separate statistics, with arena-only Elo. Arena KOs, defeats, forfeits and draws neither increment nor reset the wilderness streak or best streak and cannot trigger Rampage, streak powers or Ascension. Wilderness PvP/PvE death and tagged wilderness disconnect execution reset the wilderness streak; best streak persists. Do not reset best on Ascension. Duplicate/replayed results cannot grant effects, money or statistics again.

| Streak | Requested behavior | Implementation requirements |
|---|---|---|
|3–4|Speed I for 5 seconds and full hunger/saturation after an eligible kill; white wind trail|Clamp to native maxima, qualify hunger APIs, one grant per result.|
|5–6|Speed I/Night Vision while streak active; melee ignition for 2.5 seconds;2 absorption hearts for 30 seconds on kill; hunger refill; civic episode|“Permanent” means only while the qualifying streak exists. Refresh absorption rather than accumulate unlimited shields. Fire damage/regen impact depends on actual engine/armor/effects; do not promise exactly 1 heart.|
|7–9|Jump-crit Slowness I for 1.5 seconds; one Phoenix per streak; hunter sampling5 seconds|Qualify true critical-hit detection, not every airborne swing. Persist consumption and cooldowns.|
|10|Hall of Fame, 200-coin Treasury Ascension reward, controlled power/streak retirement|Financial implementation requires the approved Treasury/escrow contract; freeze one achievement receipt and never pay unfunded or erase escrow.|

Streak powers are wilderness-only; suppress functional effects during rated arena staging/ACTIVE/GG/return. Arena Phoenix never prevents KO. Preserve charge/eligibility without granting arena effects; restore eligible powers only after safe wilderness transition. Arena KOs cannot change wilderness streaks or grant their hunger/heal/speed/absorption/fire/slow rewards. Harmless cosmetics are allowed. Prove suppression for pre-entry buffs/fire/projectiles, with ownership-safe restoration. Hunter/target abilities require wilderness eligibility.

Wilderness powers are cumulative in entitlement, with explicit effect precedence: Speed II overrides Speed I temporarily; shorter buffs never downgrade stronger external effects. Attribute effect ownership so cleanup does not indiscriminately remove legitimate potions/beacons/vendor effects. Define retention/restoration and renewal cadence. Scope allied/outsider hits before applying flame/slow/shockwave; do not let particles or secondary damage recursively trigger the same power.

Phoenix is a proposed fatal-hit interception that preserves life at 4 hearts, pushes eligible nearby enemies approximately 5 blocks and grants Speed II for 4 seconds, once per streak. Knockback distance depends on walls/terrain; never teleport through protected geometry to guarantee 5 blocks. The ability contract defines radius, totem priority and allowed wilderness causes; arena bypasses Phoenix. A successful Phoenix is not death/KO: no grave, payment, Slayer credit or streak reset. Reserve consumed state synchronously for subsequent same-tick callbacks; publish durable use and heal in permitted execution, with conservative recovery that cannot restore a spent charge. No arena entry until suppression and independent zero-loss KO handling are proven safe.

Ascension requires a verified wilderness bounty kill; an arena KO cannot trigger it or cash out bounty pools. The threshold is ten qualifying consecutive wilderness bounty kills; arena KOs cannot advance it, so no arena-to-Ascension threshold transition exists. Resolve the qualifying combat result and existing claims exactly once. The user intends the ascender's own civic/player holds plus the Royal Treasury to fund an automatic payout. The new Treasury proposal sets a200-coin Ascension reward; confirm disposition of own-head bounty principal separately before implementing its sweep. Never reuse the tenth victim's payout or another target's escrow. Freeze funding, contributor entitlement/refunds, account caps and retirement atomically. Disclose Ascension disposition before accepting player contributions. An already-funded reserve pays independently of current player balances only while funds remain. Hall of Fame/cosmetics can retry without repaying. Scope-specific loss of eligibility while recovery is pending must be explicit.

## 9. Arena, disconnects and Elo

Modes1v1/2v2, preformed parties or solo pairing, matched stake tier, friendly-fire suppression, commissioned protected arena. One account cannot occupy multiple queue/match roles. Revalidate forms, identity, stake, location and maintenance state on admission. Reserve all stakes atomically or through a resumable intent protocol before ACTIVE.

|Stake/player|1v1 pot/fee/winner|2v2 pot/fee/team purse|Solo2v2 winner after teammate disconnect|
|---:|---|---|---:|
|5|10/1/9|20/2/18|18|
|10|20/2/18|40/4/36|36|
|25|50/5/45|100/10/90|90|

Keep full stakes escrowed until frozen outcome. Decisive match charges10% once; ordinary two-member winning-team split must be explicitly documented (proposed equal9/18/45 each). Active2v2 disconnect eliminates only that player; no revival after reconnect, no winner coins or positive Elo. Solo partner gets the full team purse; original four-person stakes and frozen team ratings remain. If the disconnected player's team loses, apply the normal losing-team Elo deduction with the existing500floor, even while offline. If their team wins, their Elo gain is0; draws remain0. Queue/staging/post-result disconnects need distinct handling; never claw back a committed win based on a later logout.

Over 5 minutes active combat or simultaneous final opposing KOs produces DRAW: full original stakes returned to every participant, including offline/disconnected accounts, zero fee/burn/pot allocation/Elo. Distinguish refunds from winnings. Define active-clock lag/restart semantics and one deterministic event boundary so first callback does not steal a simultaneous draw. Outcome commit is irreversible; late timeouts/projectiles cannot replace it. Arena KOs in drawn matches never earn Slayer credit or change wilderness streaks; any arena-only KO attribution remains subject to approved attribution.

Zero loss: bounded synchronous damage classification/cancellation, immediate eliminated-state guard, then valid deferred healing/teleport/effects. Qualify armor/absorption/totems/Phoenix before lethal detection; raw damage≥health is not proof. A decorative1HP phase or resistance255 is not the protection mechanism. Prevent later same-tick/environmental damage and eliminated-player attacks. In2v2, first KO does not heal other active fighters; all four restore at final result. Six-second GG protection/countdown then safe plaza return; disconnected participants recover there on login.

Prove zero native item loss, no armor/weapon degradation, equipment/enchantment/offhand preservation and agreed XP/consumable behavior. If personal-gear fidelity cannot be achieved, present an approved native-custody/loaner-kit alternative. No lossy item JSON restoration. Teleport/cosmetic failure must not trap users or replay settlement.

Glory Elo: arena only, start1000, floor500,K32. Freeze prematch ratings. Winner expectation Ew=1/(1+10^((Rl-Rw)/400)); d=round(32*(1-Ew)); winner+=d; loser=max(500,loser-d). The rating contract defines rounding ties. For2v2 use exact team averages; each eligible teammate gets normal d, individual loser floors apply. Solo clutcher gets normal d, not double. A disconnected winner gets0gain; a disconnected loser receives the normal loss clamped at500; draws change nobody's Elo. Floor creates intentional non-zero-sum points, never coins. Equal1000 gives1016/984; equal500 gives516/500. Persist rating receipt once per final match.

Wilderness combat tag lasts10seconds after valid attributed hunter damage. Before-leave is restricted; after-leave lacks inventory access. Immediate execution/grave is a requested feature requiring native proof, not a promised working API. Never duplicate saved player inventory into a grave. Coordinate actual-death/native inventory custody with the existing Grave vendor. If unsupported, obtain approval for deferred reconnect consequence/financial alternative. Server shutdown/crash is not proof of deliberate flight. Arena disconnect never creates a grave.

## 10. Prestige, structures and UI

Authoritative Slayer standings use only eligible wilderness bounty-kill receipts; arena wins/losses/knockouts have their own standings and cannot enter Slayer rankings; richest uses the existing verified wealth ranking with explicit new-escrow treatment. Include offline accounts; specify ties honestly. Crown/dollar icons and particles compose with existing chat/nameplates. Sanitize names; no command interpolation. Coalesce dethrone alerts and bound particle work. Preserve Minecraft-day richest announcements; an additional nightly Slayer/wealth broadcast needs explicit policy, not an accidental duplicate of that feature.

Package source structures under a named BP namespace, verify actual load IDs and block states, then commission dimension/origin/rotation and local-to-world transforms. Derive pit/gates/returns from surveyed geometry, not the old example. Validate arena/board/bank/claims/world-border overlap, safe headroom, protected display frames and interaction raycasts. Eight frames require pagination/rotation if more targets exist; forms remain authoritative. Named trophy heads and real player skins are distinct capabilities.

UI shows fee/principal breakdown, survival payout terms, cutoff/cancel deadline, actual funded civic/player amount, power/radar state, tracker entitlement, stakes/refunds and pending versus paid status. Ordinary play is automated, but corrupted/ambiguous state must fence operations and expose typed recovery rather than assert instantaneous settlement. Never promise100% completion across outages.

## 11. Architecture, order and Gemini working contract

Read AGENTS.md, current CODEX_HANDOFF.md, Git dirty state and active worker ownership before edits. The handoff is concurrently maintained; append targeted facts without replacing unrelated work. Source facts override stale reports. Significant implementation requires applicable user approval; receiving this document for review alone is not that approval. Do not push/merge/deploy/change live worlds. Preserve unrelated experiments and assets.

1. Close the remaining decisions in section2 for the release scope and obtain implementation approval. Record versioned policy constants and supersession in the bank/lottery specifications.
2. Prepare isolated pinned dependencies and disposable capability probes: pre-hurt/Phoenix/no-loss, logout custody, HUD/biome, selective footsteps/vibrations, crits/effects and asset placement. Report unsupported features before building dependent gameplay.
3. Reconcile and qualify current COW storage first; production finance waits for existingp95 ≤ 25ms/max ≤ 50ms transaction targets, notification p95 ≤ 10ms and zero watchdog. Never weaken the workload or skip journal publication to pass.
4. Financial owner alone integrates core types/storage/migrations/ledger/fee policy and new bounty/arena/daily/Mega/civic claims. Add every validator, checksum, operation type and cap diagnostic. No second persistence system.
5. Build pure arena/Elo/streak/bounty/lottery state machines against frozen typed gateways; test recovery and fault races before runtime wiring.
6. Wire runtime adapters, Grave/vendor protection, safe positions, effects, tracker and startup; then terminals/forms/boards/notifications and packaging. No helpers-only completion claim.
7. Run integrated feature regressions and representative performance workloads, optimize measured bottlenecks, retest, qualify actual clients, package/verify and demonstrate paired-backup restore. Deliver concrete release review; deployment remains separate.

Suggested ownership under `server-addons/economy/`: finance `src/core/{types,storage,ledger,engine,fee_policy,lottery_schedule}.ts` plus new typed combat/lottery modules and core tests; runtime `src/runtime/` combat/power/tracker adapters and registered zones; gameplay pure state machines/UI/stats/HUD; assets/config/packaging/probes under existing tool structure. Exact files and non-overlap must be frozen before parallel workers. Existing bank owners retain shared-file ownership until coordinated integration.

Use existing discovered `_test.ts` core/runtime/bank/gameplay suites and packaging Python tests; do not place unregistered root `.mjs` tests and claim they ran. Validate actual discovered counts and meaningful output: the current handoff records existing runner false-positive issues under correction. Run appropriate `tools/check.mjs` typecheck/test/build/validate/package/verify-dist commands with prepared dependencies. Worker implementation needs explicit owned paths, scoped read/write grants, exact permitted commands and setup preflights; research stays read-only. No recursive delegation, unrestricted permissions or duplicate jobs on polling timeout. Follow project High-reasoning/independent-review rules.

## 12. Acceptance and delivery

Financial: invariant after every stage; Daily cap/Treasury routing/reservation/refund concurrency; historical-burn preservation; genesis replay; migration of paid old100-coin prizes/tickets; ticket charging policy; account caps/offline claims; no duplicate bounty/survival/counterkill/Ascension payout.

Schedules: Chicago DST/UTC date crossing;20:30/21:30/21:59/22:00 equality; Mega Saturday draw-or-cancel/refund, Sunday new round; Saturday Daily disabled and Chicago-day fee rerouting; absence of Saturday Daily/Mega overlap; waiting participation; clock rollback/restart; late tickets; fixed saved winner and deadline.

Combat: all stake tiers,2v2 partial disconnect/solo clutch/reconnect; confirmed disconnected-loser Elo deduction/floor/offline replay; full draw refunds; arena-to-wilderness statistical isolation; wilderness lethal/Phoenix/totem ordering; arena perk suppression and zero-loss KO/draw ordering; friend/outsider/cross-zone/projectile/environment cases; anti-farming eligibility; kill-at10/expiry/Ascension races; zero item wear/loss/duplication and safe returns.

Abilities: HP thresholds in health points, all durations/cooldowns, nonstacking absorption, stronger-effect preservation, relog/restart charge abuse, client trail visibility, selective silence/vibration proof, actual crit detection,30/5second radar, biome unavailable handling and shared HUD priority. Test mobile, console and PC; unavailable platforms remain unqualified.

Recovery: faults before/after intent, root publication, claim, disconnect/charge consumption, native custody, prize selection, refund and teleport; ambiguity fences; exact-once receipts; no lost principal or rerolls. Bounded recovery queues and atomic root consistency.

Performance: freeze player/contract/license/match/power counts; record p50/p95/max transactions, tick cost, memory, property bytes, particle/sound/query counts and prolonged churn/GC. One world scan per tracker/particle per tick is not acceptable without measurement/bounds. Preserve existing economy parity/regressions and all stated SLA gates.

Deliver actual changed paths, source/build hashes, discovered-test results, native/client receipts, measurements, unresolved limitations, recovery/rollback instructions and remaining approvals. This audit performs document/source checks only; it does not assert combat implementation or native qualification has passed.

## Evidence

Local SDK inspection supports `Dimension.getBiome` and restricted pre-hurt callbacks. Official references: [Dimension](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/dimension?view=minecraft-bedrock-experimental), [EntityHurtBeforeEventSignal](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/entityhurtbeforeeventsignal?view=minecraft-bedrock-experimental). Existing audit asset/API receipts remain in this directory. Preserve originals and prior reviews as historical evidence; this full handoff is the current expanded proposal once decisions are recorded.
