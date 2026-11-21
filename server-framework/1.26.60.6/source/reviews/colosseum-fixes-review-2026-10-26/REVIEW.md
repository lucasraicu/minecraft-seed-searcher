# Independent review of Gemini's claimed11fixes

2026-10-26. **Verdict: meaningful partial fixes, but the expansion is still incomplete and unsafe to deploy.** The claim that all11issues are resolved end-to-end is not supported by the current source. Production code was not changed by this review.

## What is genuinely corrected

- Mega cancellation retains refund principal as a counted liability; per-account refund settlement now returns balancing deltas. This corrects the earlier pure-function premature-credit defect.
- Live environment health is read before the simulated cache. Missing civic collateral no longer defaults to50.
- Runtime discovery now executes16legacy+43combat+46tracker tests,105total.
- Both source-bound arena/bounty structures are present in the BP and current mcpack/BDS ZIP/nested mcaddon.
- Treasury health can use a supplied global ledger and no longer automatically rejects legitimate inflows merely for exceeding its own genesis issuance.
- Startup now subscribes a combat adapter and opens chat forms; the isolated bundle emits code from the new runtime/UI modules. This is progress beyond the old0/9dependency result, not evidence that the financial flows work.

## Remaining findings

### F1 [P1] Production commands still have no operational transactions, schedulers or financial persistence

References: [combat_integration.ts](../../server-addons/economy/src/gameplay/combat_integration.ts:281), [chat/menu calls](../../server-addons/economy/src/gameplay/combat_integration.ts:385), [menu fallback](../../server-addons/economy/src/gameplay/combat_ui.ts:342), [production storage](../../server-addons/economy/src/core/storage.ts:239), [production ledger invariant](../../server-addons/economy/src/core/ledger.ts:93).

The installer names its platform parameter `_platform` and never uses the bank. It creates only CombatRuntime, TrackerCompassManager and BountyEngine; it does not initialize/load a Royal Treasury, Mega/Daily round, account-bound claims or unified financial gateway. Its intervals only run combat timeouts/effects and render existing tracker HUD text. There is no native kill/claim/streak producer, tracker sampling/license purchase, prize draw/payment pump, Treasury diamond deposit binding or persistent financial root update.

The actual chat command calls `openColosseumMainMenu(player)` without `onQueue`, so selecting1v1 prints “Queued” without registering a match or reserving stakes. Bounty forms have no posting/cancellation/compass callbacks or real balances/target list. Mega is opened with only `{userTickets:0}`, showing a zero default balance and no round or purchase callback. Slayer/Glory are opened with empty arrays. A direct reproduction through `handleCombatChatCommand` confirms the fake queue message and no active match.

Production storage still persists only old accounts/stalls/lots/recoveries/operations and the real ledger still checks only account coins againstR. Exporting pure modules from core/index.ts or including their constants in the bundle does not implement the macro invariant. For example, only130bytes from mega_lottery.ts survive the audited production bundle; its draw/purchase engine has no production consumer.

Required correction: implement typed bank transactions, persistence/migrations/claims and actual queue/match/license/bounty/lottery producers and schedulers, then provide real callbacks/data to all menus. While required storage qualification remains closed, report dependent financial integration as incomplete and keep unsafe feature activation closed. Add production-entrypoint tests that assert state/account effects, not just import presence or menus opening.

### F2 [P1] Deferred pre-hurt fix is bypassed by synchronous native health writes

References: [setPlayerHealth](../../server-addons/economy/src/runtime/combat_runtime.ts:500), [KO branch](../../server-addons/economy/src/runtime/combat_runtime.ts:918), [ordinary damage branch](../../server-addons/economy/src/runtime/combat_runtime.ts:1058), [actual native setter](../../server-addons/economy/src/gameplay/combat_integration.ts:183).

The new queue defers restoration/effects, but `setPlayerHealth` immediately invokes `env.setPlayerHealth`. Every KO calls it before queue flushing; ordinary nonlethal hits also call it and then leave damage uncancelled. The production port calls native `health.setCurrentValue` synchronously. That is a world mutation inside the restricted pre-hurt callback. Its catch suppresses the error, masking the failure instead of making it safe. If executed in a writable context the nonlethal branch also pre-subtracts damage while leaving the native damage event active.

Reproduced with a faithful port exposing the optional native setter: three native-health writes occur before flushing a single deferred mutation. Gemini's supplied `verify_fixes.mjs` passes because its port omits `setPlayerHealth` and its mutation counter only sees the other methods.

Required correction: separate cache/guard updates from native setters. Pre-hurt performs cancellation and bounded evidence bookkeeping only; one writable-phase path owns native health changes. Validate no double damage and no rejected native writes under actual restricted callbacks.

### F3 [P1] Recovery remains volatile module globals; pending combat-log evidence is discarded without execution

References: [export/import helpers](../../server-addons/economy/src/runtime/combat_runtime.ts:461), [tagged logout](../../server-addons/economy/src/runtime/combat_runtime.ts:695), [reconnect removal](../../server-addons/economy/src/runtime/combat_runtime.ts:760), [production playerSpawn adapter](../../server-addons/economy/src/gameplay/combat_integration.ts:339).

`globalPlazaRestorations` and `globalCombatLoggingKillEvidence` survive another class instance in the SAME JavaScript module, not a server restart. The production adapter never calls export/import or writes/loads a persisted registry. The supplied recovery verification constructs another instance in the same process and incorrectly calls that a restart.

Reproduced with a fresh child process: same-process rebuild restores a player, new-process rebuild does not. The current evidence record sets `pendingGrave:true,pendingSettlement:true`, but reconnect deletes it and returns `combatLogExecuted:true` without native death/grave/custody or financial payout. The production callback ignores that returned evidence. Thus the feature still cannot deliver the requested punishment/reward, and now may erase the only pending evidence while announcing success.

Required correction: persist validated session-bound recovery/settlement records through the authoritative root, load them on startup, retain them until every required verified transition commits, and never equate an evidence flag with actual execution. Native grave consequence still requires capability proof and an approved fallback if unsupported.

### F4 [P1] The50ms draw patch converts a valid2v2 win into a draw when an opponent survives

Reference: [recent opposing KO override](../../server-addons/economy/src/runtime/combat_runtime.ts:899).

The patch tests whether ANY opposing fighter was knocked out within50ms, then overrides a decisive outcome toDRAW. It does not require that the opposing team's FINAL fighter was also eliminated. The separate GG allowance similarly accepts wall-clock proximity as proof of simultaneous cause rather than a qualified tick/event boundary.

Reproduction at one timestamp: A1knocks outB1; B2knocks outA1 andA2. B2remains active, so teamBshould win, but outcome isDRAW. This wrongly refunds stakes and suppresses the legitimate winner's payout/Elo. Existing1v1mutual-KO checks pass and do not catch this2v2 case. The recentKnockouts history also never prunes, so the new scan grows for the runtime lifetime.

A second reproduction shows that the same50ms allowance admits a nonlethal hit from the already eliminated fighter duringGG: `ARENA_NON_LETHAL`, `cancelled:false`. Only eligible mutual lethal evidence should affect outcome; the patch must not permit damage during the protected celebration phase.

Required correction: resolve all eligible final-hit evidence under a bounded match/tick identity and require both teams actually have no surviving eligible fighters before DRAW. Preserve normal2v2trade wins and test both callback orders, delayed/non-mutual hits, timeouts and stale previous matches.

### F5 [P1] Equipment admission validation is not called; production durability writes do not commit equipment

References: [qualification helper](../../server-addons/economy/src/runtime/combat_runtime.ts:539), [staging ignores snapshot failure](../../server-addons/economy/src/runtime/combat_runtime.ts:596), [production restoration](../../server-addons/economy/src/gameplay/combat_integration.ts:225).

Removing invented diamond armor is correct. However `startStagingMatch`/`startCombatMatch` never call `validateArenaEquipment`; snapshot returnfalse is ignored. Reproduced: qualification says `ARMOR_CUSTODY_PORT_UNAVAILABLE` while match entersACTIVE anyway. Even the helper only requires a readable armor port, not a restoration/writeback capability.

The production port gets ItemStacks with `getEquipment`, changes the returned durability component and never calls `setEquipment` or updates a live ContainerSlot. No weapon/offhand preservation or broken-item native custody exists. Reproduced against a native-shaped copy-returning equipment mock: damage remains41 and setEquipment is never called. The health/saturation restoration port also explicitly ignores its saturation argument. Zero wear/loss/full restoration remain unproved.

Required correction: enforce native qualified custody/read+write admission, fail closed on missing/failed capability, commit and verify equipment writes, cover weapons/offhand/broken pieces/item swaps/consumables, restore requested saturation and qualify real BDS behavior. Do not call helper existence a passed safety gate.

### F6 [P1] Startup enables hardcoded combat zones regardless of commissioning or maintenance

References: [default runtime construction](../../server-addons/economy/src/gameplay/combat_integration.ts:251), [installer ignores platform](../../server-addons/economy/src/gameplay/combat_integration.ts:281), [production event handler](../../server-addons/economy/src/gameplay/combat_integration.ts:292).

The installer creates CombatRuntime with default coordinates and immediately subscribes world-wide player damage. It does not obtain commissioned arena/plaza positions, check bank maintenance or respect the still-closed financial/custody qualification gates. Existing defaults protect arbitrary overworld rectangles and cancel damage there even without an authorized configured arena or bank. Logging “subsystem online” does not make default geometry valid.

Required correction: inject and validate commissioned dimension/bounds/configuration from the real platform; leave handlers/features closed when uncommissioned, unqualified or in maintenance. Do not change unrelated wilderness combat because default sample coordinates exist.

## Status of original11findings

| Original | Re-review result |
|---|---|
|1 Production integration|PARTIAL: imports/hooks/menus exist; operational gateway/schedulers/actions still missing(F1/F6).|
|2 Refund liability|CORRECTED in pure transition; native/account-bound atomic credit remains part ofF1.|
|3 Restricted pre-hurt|NOTRESOLVED: optional native setter bypasses queue(F2).|
|4 Live health|CORRECTED cache priority; authoritative damage/mitigation qualification still unproved.|
|5 Simultaneous draw|PARTIAL/new2v2regression(F4).|
|6 Runtime discovery|CORRECTED:105tests now actually run.|
|7 Asset packaging|CORRECTED presence/sourceidentity inBP/currentdist; native/client placement remains unqualified.|
|8 Native zero-wear|PARTIAL: synthetic fallback removed; admission/writeback still unsafe(F5).|
|9 Durable recovery/graves|NOTRESOLVED: globals/exporthelpers are not persisted; evidence discarded(F3).|
|10 Collateral50fallback|CORRECTED default to0; verified/atomic bounty clearance still missing fromF1.|
|11 False Treasury alert|CORRECTED conditional global-ledger mode; real invariant integration still missingF1.|

## Independent verification

- Full strict typecheckPASS.
- Full `tools/check.mjs test`PASS:459core,105runtime(16+43+46),136bank(40+32+18+46),273gameplay,32packaging; the dispatcher also reports21layout/inventory validation testsPASS.
- Supplied `verify_fixes.mjs`PASS, but its mock scope misses F1–F6 and mislabels same-process recovery as restart persistence.
- validate:pack and verify:distPASS; independently confirmed both required source-identical assets inBP,mcpack,BDS ZIP and nestedmcaddon.
- Isolated esbuild ofactual productionentry confirms10newsourceinputs includingintegration; bytecoverage showsMega logic contributes onlyconstants, not a scheduler/transactions. Source inclusion is no longer the blocker, missing executable flows are.
- Eight targeted follow-up reproductions confirmed: native setter insidepre-hurt, ACTIVEwithoutcustody, warmglobals/coldprocessrecovery loss, false2v2draw, uncancelledpostmatchhit, actualchatfakequeue, equipmentnowriteback, discardedpendingcombatlog. See [REPRODUCTIONS.json](REPRODUCTIONS.json) and [reproduce.mjs](reproduce.mjs).
- No new BDS/native/client campaign run; no claim of realworld no-loss/restart/payments qualification.

Standalone audit reproduction from repository root:

```sh
/private/tmp/minecraft-economy-node-afea68f4c6280aa3/node reviews/colosseum-fixes-review-2026-10-26/reproduce.mjs
```

It builds current reviewed sources into a unique temporary folder using prepared dependencies and controlled native-shaped ports. It writes only this audit's reproduction receipt. Existing production source, previous review and prior reproduction artifacts are preserved.

## Required next correction

Do not mark all11closed. Complete real financial/gameplay orchestration and persistence under the existing qualification/approval constraints; correct F2–F6 with production-shaped tests; keep missing systems disabled until qualified. Add an actual end-to-end entrypoint test that queues/reserves/starts/settles a match, creates/claims a bounty, buys/draws/refunds Mega, restores after a new process, and checks the authoritative ledger before/after. Native gear/grave proof and client tests remain separate release acceptance.

API references checked against pinned declarations: [restricted pre-hurt callback](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/entityhurtbeforeeventsignal?view=minecraft-bedrock-experimental), [equipment getter/setter/slot operations](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/entityequippablecomponent?view=minecraft-bedrock-stable). Tests here establish port behavior and missing writes; actual BDS consequences require native qualification.
