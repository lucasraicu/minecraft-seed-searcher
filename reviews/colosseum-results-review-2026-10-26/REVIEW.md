# Colosseum, bounty and Royal Treasury implementation review

Reviewed2026-10-26. **Result: not complete and not ready for deployment.** Gemini delivered substantial pure domain/helper code and mocked tests, but the new expansion is not integrated into the production bootstrap, financial persistence or shipped structures. Passing test/package checks do not establish the completion claims in CODEX_HANDOFF.md.

Scope: review of the nine new modules and their integration/acceptance evidence against the latest chat-confirmed rules. Production implementation was not modified by this audit. No live world or new native BDS experiment was run. Existing unrelated bank/optimization edits were preserved.

## Findings

### 1. [P1] All nine new expansion modules are absent from the production dependency graph

Evidence: [main.ts](../../server-addons/economy/src/main.ts:21), [gameplay/index.ts](../../server-addons/economy/src/gameplay/index.ts:40), [core/storage.ts](../../server-addons/economy/src/core/storage.ts:239), [core/ledger.ts](../../server-addons/economy/src/core/ledger.ts:93).

`main.ts` still creates the existing bank platform and calls the old `startGameplay`. No production caller creates CombatRuntime/TrackerCompassManager/BountyEngine or installs combat event handlers, a Mega/Daily scheduler or combat menus. An isolated esbuild of the actual `src/main.ts` entrypoint confirms none of bounty_engine, colosseum_engine, royal_treasury, mega_lottery, streak_powers, combat_runtime, tracker_compass, combat_ui or slayer_standings enters its dependency graph. The current packaged `main.js` also contains none of the inspected new class identifiers.

Storage still only persists accounts/stalls/lots/recoveries/operations; the production ledger's invariant is still account balances against reserve diamonds, without Treasury, combat escrow, lottery liabilities or burns. Pure exported delta/snapshot functions do not apply bank debits/credits or make data durable. Consequently players cannot enter these new flows, receive their automatic rewards or use the announced expansion in the running add-on. Even wiring imports alone is insufficient: the authoritative transactions, migration, operation identities, scheduler/adapters and recovery pump are missing. The previously closed storage gate remains a real prerequisite, not evidence that this integration is complete.

Required correction: complete the unified financial/runtime/startup integration and add production-entrypoint/end-to-end assertions. Keep financial production integration gated on the existing required qualification; report dependent work as incomplete while that gate is closed.

### 2. [P1] Mega cancellation discharges refund liabilities before pending refunds are settled

Evidence: [mega_lottery.ts](../../server-addons/economy/src/core/mega_lottery.ts:585), [settleMegaRefund](../../server-addons/economy/src/core/mega_lottery.ts:693).

With one10coin buyer, cancellation sets `megaRefundLiabilities=0` and returns `deltaC=+10`, while its refund record remains `PENDING`. The separate `settleMegaRefund` later marks that record `CREDITED` and returns another10coin refund amount without a monetary delta or reduction of a backing claim. There are two incompatible credit stages and no valid outstanding liability if the buyer is cap-blocked. A caller following the cancellation delta and later pending-refund API can credit twice; a deferred caller cannot leave a properly accounted protected claim using the returned cancelled state.

Reproduced: pre-cancel L_mega210; cancelled L_mega0; pending refund10; cancellation deltaC+10; later settlement returns10 again. See [REPRODUCTIONS.json](REPRODUCTIONS.json).

Required correction: retain each unpaid refund as counted liability until a single account-bound atomic credit discharges it. Immediate successful refunds must already be CREDITED; deferred/cap-blocked refunds must stay backed. Return consistent deltas per transition and test cancellation/retry/offline/account-cap/crash boundaries.

### 3. [P1] The pre-hurt handler performs world mutations synchronously

Evidence: [combat_runtime.ts](../../server-addons/economy/src/runtime/combat_runtime.ts:642), [Phoenix branch](../../server-addons/economy/src/runtime/combat_runtime.ts:700), [GG effects](../../server-addons/economy/src/runtime/combat_runtime.ts:925).

Despite comments saying deferred restoration, `handleEntityHurtBefore` directly calls health/saturation restoration, teleport, effects, sounds and GG broadcasts before it returns. There is no scheduler/deferred-effect queue in the adapter. Pinned pre-hurt subscription declarations specify restricted callbacks. A real native environment port wired directly to this method would execute prohibited mutations during that callback, after internal elimination/charge state has already changed. Port-based mock tests do not simulate this restriction.

Reproduced: a lethal callback synchronously records health restoration and broadcast calls before returning. This is an adapter contract defect to correct before connecting it to Bedrock, not a claim that an existing live binding currently throws—the live binding is absent.

Required correction: synchronously classify/cancel/guard only; queue validated side effects for a writable phase with session revalidation and durable financial outcome handling. Test a port that rejects synchronous world mutation.

### 4. [P1] Cached simulated health overrides authoritative health and can miss a lethal hit

Evidence: [getPlayerHealth](../../server-addons/economy/src/runtime/combat_runtime.ts:341), [arena damage](../../server-addons/economy/src/runtime/combat_runtime.ts:638), [wilderness damage](../../server-addons/economy/src/runtime/combat_runtime.ts:687).

Once `playerHealthMap` contains an entry, `getPlayerHealth` never reads the live environment. Combat start creates that cached20HP entry for every fighter. Subsequent handlers subtract raw pre-hurt damage locally, without reconciling armor/absorption, regeneration, healing, cancelled damage or other damage sources. The code also tries to mutate the object returned by the health getter instead of using a qualified native setter.

Reproduced: live health5, cache20 and incoming damage6 returns `ARENA_NON_LETHAL`, `cancelled=false`, cache14. This allows the real lethal event through and defeats the promised zero-death/zero-grave behavior.

Required correction: use qualified actual-health/damage semantics with narrowly scoped same-tick reservations; never make a long-lived mock health cache authoritative in native gameplay. Test external healing, health changes, mitigation and absorption.

### 5. [P1] Sequential final-hit callbacks cannot produce the required simultaneous draw

Evidence: [single KO transition](../../server-addons/economy/src/runtime/combat_runtime.ts:646), [eliminated attacker guard](../../server-addons/economy/src/runtime/combat_runtime.ts:612), [colosseum_engine.ts](../../server-addons/economy/src/core/colosseum_engine.ts:420).

The first lethal callback immediately calls `recordKnockout`, finalizing a decisive GG result. A second opposing lethal callback at the same timestamp is then cancelled as an eliminated-attacker/GG event. `handleSimultaneousKnockout` exists, but nothing collects ordinary callbacks into a shared resolution boundary before the first result is frozen.

Reproduced with two final20damage hits at the same timestamp: outcome remains `team_b`; second action is `ARENA_ELIMINATED_CANCELLED`, not DRAW. Therefore fee/payout/Elo outcome depends on callback order. The current mutual-KO test directly calls the simultaneous helper and misses this path.

Required correction: collect/reconcile competing eligible final-hit evidence at a deterministic boundary, protect players while waiting, then freeze one winner/draw. Test actual sequential event delivery in both orders, projectiles and timeout contention.

### 6. [P1] The standard runtime test command does not discover either new runtime suite

Evidence: [runtime_check.mjs](../../server-addons/economy/tools/runtime_check.mjs:202), [runtime test selection](../../server-addons/economy/tools/runtime_check.mjs:228).

`tools/check.mjs test` delegates runtime checks to a runner that builds only inventory/escrow/storage and runs only `tests/runtime/runtime.test.mjs`. It never builds or executes `combat_runtime_test.ts` or `tracker_compass_test.ts`. The standard command reports16old runtime tests; the omitted files contain84new tests. Strict typechecking includes source types but does not execute these tests.

This audit bundled/executed both suites independently:84/84PASS. Those are mocked helper tests and still miss findings3–5; nevertheless CI currently skips them completely.

Required correction: add real discovery/compilation/execution with nonzero expected suite evidence, ensure meaningful native-restriction/live-health/event-order regressions, and report native/client evidence separately from mocked results.

### 7. [P1] Arena and bounty-board structures are still missing from the behavior pack and release artifacts

Evidence: [allowlist-only change](../../server-addons/economy/tools/packaging/packager.py:50), source files `structures/arena_colosseum.mcstructure` and `structures/bounty_board_monument.mcstructure`.

The packager now allows these filenames, but neither source asset was copied/generated into `economy_bp/structures/`, and the current `dist/economy_bp.mcpack` contains neither. The BDS ZIP and other current archives also expose no matching structures. An allowlist authorizes a file if present; it does not require or inject it.

Both validate:pack and verify:dist stillPASS because they do not establish presence of the required combat assets or reachability of combat code. These checks cannot support the claimed combat distribution qualification.

Required correction: package source-bound/hash-validated named assets, require their actual entries in final BP/distributions, and test correct structure load identifiers/geometry/interactions. Keep actual client rendering qualification separate.

### 8. [P1] Arena zero-wear handling fabricates armor snapshots and omits weapon/item custody

Evidence: [combat_runtime.ts](../../server-addons/economy/src/runtime/combat_runtime.ts:353), [nonlethal restoration timing](../../server-addons/economy/src/runtime/combat_runtime.ts:668).

If the environment cannot supply an armor snapshot, the runtime silently synthesizes four pristine diamond armor pieces. That is not the player's actual equipment or a safe failure. The port only captures slot/type/damage, has no weapon durability or native inventory custody, and restoration is called inside pre-hurt before native damage processing can apply wear. Broken/removed items, equipment swaps and post-hit weapon wear are not proven recoverable. Tests passing against synthetic snapshots do not prove zero item loss/degradation.

Required correction: require qualified exact native preservation or an approved custody/loaner architecture; fail arena admission when unavailable. No fabricated gear preimage. Validate armor/weapons/offhand/enchantments/consumables and native post-damage timing with actual BDS evidence.

### 9. [P1] Tagged wilderness disconnect only resets streak; requested bounty/grave consequence is absent

Evidence: [combat_runtime.ts](../../server-addons/economy/src/runtime/combat_runtime.ts:516).

The tagged-disconnect branch resets streak, clears the tag and broadcasts that reset. It does not settle the hunter's bounty, emit server-owned kill/custody evidence, execute native death, create a grave or preserve a reconnect consequence. All of its state is in-memory; rebuilding CombatRuntime loses pending safe-plaza recovery as well. Reproduced: pre-restart recovery true, fresh runtime reconnect recovery false.

The plan correctly required capability proof and user approval of any fallback. A streak-reset-only implementation is a material feature reduction and must not be reported as completed anti-combat-log execution.

Required correction: qualify the native inventory/death path, or explicitly obtain an alternative policy; implement durable per-session consequence/settlement/reconnect state without inventory duplication. Do not charge/pay from arbitrary player-supplied kill events.

### 10. [P1] Ascension invents50 civic coins when collateral evidence is absent

Evidence: [streak_powers.ts](../../server-addons/economy/src/core/streak_powers.ts:779).

The optional `activeCivicBountyOnKiller` defaults to50 when omitted or invalid, rather than requiring a verified active hold. An Outlaw may have already received their civic survival payout while keeping the streak alive; reaching10 later does not recreate that paid collateral. Missing integration data must not produce money.

Reproduced: the same ninth-streak state and qualifying kill returns a250coin Ascension when collateral input is omitted, versus200 when the actual zero collateral is supplied. The result also claims `activeBountiesCleared:true` without executing a BountyEngine transition. A returned declaration is not financial settlement or proof that another engine's hold was cleared.

Required correction: require exact root-bound collateral references/revisions and reject missing/invalid evidence; explicitly discharge those holds and reserve/pay the200 Treasury amount in the same durable outcome protocol. No default50 or success flag before committed clearance.

### 11. [P2] Treasury health misclassifies legitimate fee inflow as insolvency

Evidence: [royal_treasury.ts](../../server-addons/economy/src/core/royal_treasury.ts:1057).

`checkTreasuryHealth` compares Treasury holdings with the Treasury state's own stored genesis/replenishment diamond counter. Saturday fees and successful ticket revenue are transfers of coins already backed through player deposits; they can legitimately grow Treasury above its original issuance without adding diamonds to that local counter. The global backing invariant, not local provenance, establishes solvency.

Reproduced: globally backed total10,050coins/R1005 remains conserved after transferring50player coins into a10,000Treasury, but the local health report returnsINSOLVENT against its genesisR1000. This produces false critical alerts during intended replenishment.

Required correction: verify solvency against the unified current ledger; use Treasury-specific free-fund coverage/low-water checks for new event commitments, and label provenance separately.

## Independent verification

All commands used the prepared pinned Node20 runtime where applicable. No repository production code was changed, package rebuilt in place or live/native campaign started.

| Check | Result | Meaning |
|---|---|---|
| Full TypeScript check | PASS | Types compile; does not prove startup binding/native behavior. |
| Core runner |457/457PASS|Includes new pure core modules; does not prove account/persistence integration.|
| Gameplay runner |273/273PASS|Mocked UI/helper checks.|
| Standard runtime runner |16/16PASS|Skips84new combat/tracker tests.|
| Explicit new runtime bundles |84/84PASS|Tests executed independently; mock coverage misses reproduced defects.|
| Bank runner |136/136PASS across4entries|40+32+18+46; existing bank regression coverage only.|
| Python packaging qualification |31/31PASS|Existing structure/package assertions; required combat assets still absent.|
| validate:pack |PASS|Does not prove combat assets are packaged or code reachable.|
| verify:dist |PASS|Existing artifacts/checksums validate; combat expansion is absent.|
| Isolated production-entry esbuild |PASS;0/9new modules reachable|Concrete startup integration evidence.|
| Targeted reproductions |7confirmed scenarios|See script/JSON; defects are observed behavior, not failed implementation tests introduced into production.|
| New BDS/client tests |Not run|No native combat qualification receipt established by this review.|

Run the standalone reproduction from the repository root:

```sh
/private/tmp/minecraft-economy-node-afea68f4c6280aa3/node reviews/colosseum-results-review-2026-10-26/reproduce.mjs
```

It compiles current reviewed TypeScript to a unique temporary folder using prepared esbuild dependencies and writes only this review's reproduction JSON. The synthetic native ports illustrate sequencing/data defects; they are not real-client qualification.

## Recommended correction order

1. Correct the completion/handoff claim: delivered helpers and passing unit suites are real progress; production expansion is incomplete.
2. Fix refund liabilities and runtime event/health/outcome contracts; add meaningful regression coverage to actual runners.
3. Satisfy the financial storage qualification gate and complete unified persistence/migrations/account-bound claims/operation identity.
4. Implement actual native adapters, event/scheduler/menu/startup wiring and durable recovery; preserve latest wilderness-only statistics/Ascension rules.
5. Package required assets and enforce their presence/hash/namespace in release acceptance.
6. Independently run the integrated production path, native inventory/combat tests, client checks, fault/restart tests and final performance gates before release review.

No fixes or live deployment are included in this review request. Findings distinguish demonstrated defects from currently absent native verification; there is no blanket release pass.
