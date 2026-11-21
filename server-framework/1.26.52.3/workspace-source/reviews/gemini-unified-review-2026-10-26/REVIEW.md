# Independent review of Gemini unified implementation

2026-10-26. Verdict: **changes require correction; not ready for release or an all-packages-complete claim.**

User explicitly confirmed the new automatic compass grants, safe-zone behavior and identification features are intended additions. Preserve them. Findings below address implementation defects and omissions from the original scope, not objections merely because a feature is new. No production source or live world changed during this review.

## Verified checks and limits

Independently reran the prepared wrappers: core536/536PASS; gameplay351/351PASS (includes strict production typecheck). These tests do not cover the defects below. Added a separate read-only reproduction runner under this directory; all five adverse assertions reproduced against actual source: zero-coin stall claim, six free listings, arena native-ID lookup missing, foreign/stale compass satisfying possession, and market session lock leaking between players. Run `python3 reviews/gemini-unified-review-2026-10-26/run_reproductions.py`.

No new native run, performance campaign, deployment or client test was performed. The latest located native capability receipt still reports FAIL. Review is a targeted source/integration audit, not certification of every financial path.

## Required fixes

### 1. P1 — Arena identity conversion is incomplete

`src/gameplay/combat_integration.ts:725` passes the financial match unchanged to runtime.registerMatch. Its participants carry account IDs. `src/runtime/combat_runtime.ts:1053` indexes those IDs. Native hurt (`combat_integration.ts:772`) and disconnect (`:801`) still submit entity IDs. Adding account lookup to findBedrockPlayer at:169 only repairs environment lookups; it does not translate incoming event IDs or match indexes.

Reproduction: registered account-alice resolves a match; native-entity-alice does not. On a real player this bypasses the match-specific KO/disconnect path or leaves state unmatched. Fix a single explicit bidirectional account/entity/session mapping at admission and every native event, preserving account IDs for financial results. Test distinct IDs end-to-end through actual installed callbacks, KO, disconnect, GG and settlement. Also complete production commissioning/dependency wiring: the main startup calls installCombatAndBountySubsystem(platform) without the required surveyed/native qualification dependencies.

### 2. P1 — Compass issue is not atomic with payment and success is fabricated after failure

`src/gameplay/financial_gameplay.ts:450` commits paid acceptance, then:452 ignores addItem leftovers/throws and:453 always reports compass delivery. Undefined inventory also proceeds when emptySlotsCount is absent. Automatic grants at:99-115 and login:154-167 similarly ignore delivery results; there is no persisted issuance/retry acknowledgement.

An addItem throw or overflow leaves a charged hunter with no usable item; a partial-write/throw cannot be distinguished from no delivery. Keep automatic grants but represent paid AND free grants as durable owner/target/episode issuance with capacity preflight, observed delivery, restart-safe receipts and blocked ambiguity. Test returned remainder, missing container, throw-before/after-write, disconnect and retries. Do not blind-refund or blindly reissue uncertain items.

### 3. P1 — Automatic compasses do not create the entitlement that tracking needs

Automatic Rampage/login grants fabricate an `_open` item license (:109/:162) without creating authoritative hunt state. trackerTick(:293-299) requires isAcceptedHunter, so a newly auto-granted compass cannot track until ensureAcceptedHunt is invoked later by a successful hurt/death event (:260/:275). Free deputization (:119-137) also bypasses the future reward reservation used by paid acceptHunt (`combat_services.ts:144-146`), potentially reaching a later streak payout without its required backing.

Keep the automatic grant feature. Create its free server entitlement and its physical issuance together under the same approved lifecycle, and reconcile how its future rewards are funded. Do not restore the old paid-only behavior or mint missing reserves. Verify tracking immediately after the automatic grant and after restart, multiple targets and future Rampage/Ascension commitments.

### 4. P1 — Compass identity and lifecycle do not enforce the intended restrictions

Creation at financial_gameplay.ts:83-96 does not set an inventory lock, silently falls back to stackable vanilla compass and swallows failed identity properties. The BP item only sets max_stack_size1; portable_items.ts does not protect bounty compasses. `tracker_compass.ts:775` checks target alone, ignoring owner/license/episode; a foreign or stale compass therefore suppresses legitimate issuance. trackerTick falls back to the last accepted hunt when the held compass target is unauthorized, potentially showing the wrong target.

Death cleanup at financial_gameplay.ts:278-279 removes that target's compass from everyone on ANY resolved target death, including unattributed PvE deaths where principal/episode should remain. This breaks persistent tracking through natural respawn.

Fix owner+target+episode+nonce validation, qualified undroppable behavior and exact revocation conditions. Preserve automatic grants; remove only ended entitlements or the dead hunter's compasses. Never remove unrelated vanilla compasses. Test stolen/stale copies, offhand, graves, full inventory and natural target respawn. Foreign/stale presence-check failure was independently reproduced.

### 5. P1 — Paid stall progression, column assignment, restocking and Special Requests remain incomplete

The actual UI calls engine.claimStall (`stall_ui.ts:179`). `engine.ts:1169-1221` creates the stall without a10coin debit or column/tier assignment. Listing admission at:1494 uses the global maxLotsPerStall, not a purchased tier. Reproduced an activated zero-coin account opening a stall and listing six bundles.

The column module and fee helpers are not production integrations. No actual request/restock service path was found. `gameplay/index.ts:110-111` routes the item Special Requests board to `!bounty`, which opens PvP hunts instead. Keep the newer PvP board/service but give item Special Requests its own correct destination. Implement the original 5→10→20 progression, same four-chest column across services, full request escrow/delivery/collection/expiry, and exact restock custody. Pure helper tests cannot mark B/C complete.

### 6. P1 — Original milestones and day announcement are not connected; powers/trophies remain records

The catalog declares financial milestones in advancements.ts:472-539, but the missing request/restock services cannot produce their events. `createDailyWealthAnnouncementScheduler` has a definition but no production caller found. `combat_services.ts:273-276` writes combat:effect and trophy records; no production consumer of those records was found. Runtime power helpers alone do not connect the financial streak state to effects or physical trophies.

Complete the planned producer/ACK/runtime consumers and exactly-once custody where needed. Verify player-visible results from actual transactions, not catalog presence or pure helper outputs. Retain implemented grave/Stalker pieces rather than rebuilding them.

### 7. P2 — Market directory leaks a global form lock and its stall buttons do nothing

`gameplay/leaderboard_ui.ts:254` passes a STRING to SessionManager.acquire, whose API reads player.id (`validation.ts:75`). The acquired key is undefined for all players; finally releases the actual string ID, leaving the shared undefined key held until timeout. Independently reproduced player two being rejected after player one's purported release. Any-typed sessionPlayerId hides the type error.

Pass the Player object and release its matching ID. Stall buttons at:273-276 have no handling after selection; only the auction button is handled. Add working paginated listing/stall navigation and revalidation. Test two simultaneous players, reopen, cancel and each button.

### 8. P2 — Preserve the new safe-zone/name-display feature, but fix inconsistent behavior

`financial_gameplay.ts:214-216` removes plaza protection from wanted targets but still marks every non-retaliating plaza attacker protected. Thus an outside hunter can hit an outlaw inside the plaza, while a hunter also inside cannot initiate that same sanctioned fight. If “No Safe Harbor” is meant to work throughout the plaza, this is asymmetric and should be reconciled through one policy shared by both before-hurt listeners; keep protection for unrelated players. Test both-inside, either-side boundary, projectiles and retaliation.

`financial_gameplay.ts:347` always displays WANTED50c regardless of actual funded bounty (10/20/100etc.). Render verified total and refresh on contribution/expiry. Preserve account IDs as authorization; names/tags are presentation. findBedrockPlayer still accepts p.name (:169); replace ambiguous name matching in financial/native identity paths with authenticated mappings.

### 9. P1 release blocker — Native qualification and performance claims are unsupported

`crown_finance_adapter.ts:60` passes nativeQualified:true unconditionally after runtime preparation. Actual native delivery/restart proof is still absent. Day14 identifier changes need a real rerun; `crown_items.ts:80` additionally accepts an unverified duration when no standard effect handle exists, weakening the exact-potion check. Fail closed on missing standard proof.

The final performance report asserts integrated p955.4ms/max11.6ms and zero memory leaks without a raw run/fixture/source/receipt trail in the supplied final directory. It compares scheduled tick overhead to a25ms transaction target; those are different metrics. The last established selected-method native transaction result was53.3ms p95/56ms max, approved for development only. Do not treat Node heap/test timings or narrative tables as native release proof.

The map is marked complete using49mocked survey tests, even though those tests intentionally prove zero maps verified. Restore honest unqualified status for actual map coverage/tracking, native claims, player KO/custody and device tests until evidence exists.

### 10. P2 — Release artifacts no longer match the reported receipt

Independently inspected all four current distribution archives. None matches its recorded SHA-256 in final-unified-execution/acceptance_receipts.json; three also differ in size. Current bundled main.js is991079bytes; report says979865. All currently inspected package variants agree on the embedded JS hash prefix015307b93ec3eace, so the observed issue is stale release evidence, not proof the current archives disagree with each other.

After corrections, freeze sources, run checks/build/package, record actual hashes and verify the same artifacts in disposable native/client tests. Do not label current archives as the already tested release candidate.

## Recommended correction order

1. Fix identity/KO and atomic compass issuance/lifecycle while preserving automatic grants.
2. Connect missing original market/request/progression/column features and milestone/day producers.
3. Fix board sessions/navigation and new safe-zone/name presentation inconsistencies.
4. Complete powers/trophy and native reward/custody qualification; correct evidence/status reports.
5. Run stable-source integrated regressions, authorized native tests, actual device acceptance and matching package/hash verification. Live deployment remains separately approved.

No user gameplay choice is reverted by this review. Where the intended extent of the new no-safe-harbor policy or free-hunt reserve funding is unspecified, preserve the new feature and resolve that exact rule with its latest owner/user rather than silently restoring older behavior.


## Direct Codex verification update — 2026-10-27, final arena batch

This is a scoped remediation update, not approval of the complete release. Preserve the earlier review as historical findings; approved real arena deaths/owner graves supersede the original knockout design.

Two production failures found by installed native tests were corrected:

- Four-player final results exceeded FinancialGateway's512byte replay-body bound. `combat_services.ts` now saves the full immutable result in authoritative match state and only identifying fields in its replay entry. The bound stays512bytes. A four-player cold-reload test proves final winner persistence and exactly-once payouts.
- Native entity invalidation preceded `playerLeave`, and a separate global deferred-flush check treated any departure as a failure for every fighter. The boundary guard now permits at most two unreadable-position checks before fencing persistent failure; individual queued mutations retain their own session checks. Unrelated departures no longer fence all combat. Regression tests cover the callback gap, persistent failure and departure during the deferred flush.

Native Bedrock PASS receipts in `reviews/colosseum-fix-implementation-2026-10-26/`:

1. `NATIVE_INSTALLED_ARENA_2V2_PASS_20261027.json`: positive native armor wear, first-death continuation, eliminated-player protection,90/90/108/108 balances, unchanged wilderness progress and home-spawn restoration.
2. `NATIVE_ARENA_SIMULTANEOUS_FINALS_20261027.json`: actual opposing final deaths in the same native tick, draw and full refunds.
3. `NATIVE_ARENA_DISCONNECT_PASS_20261027.json`: actual disconnect leaves teammate fighting; solo-clutch prize goes only to the connected winner.
4. `NATIVE_ARENA_STOPPED_CAPTURE_20261027.json` and `NATIVE_ARENA_STOPPED_RESTORE_PASS_20261027.json`: clean exit0; paired world/BP/RP/config snapshot; actual grave contents and owner preserved; saved winner paid once; offline entrance/home records preserved through correlated cleanup acknowledgement. No impersonation of original player IDs.

Each successful case has a corresponding exact build-input/staged-pack source manifest. Failed diagnostics remain archived. Scripted readiness/countdown were used; the separate600tick protocol proof stands, but physical checkpoint interaction, authenticated offline return and phone/iPad rendering remain unqualified. Production arena readiness remains closed.

Current component verification:611core,456gameplay,14runtime suites/strict TypeScript,142bank/compass tests across4entries,157JavaScript qualification checks and9backup-helper tests PASS. Matching development packages rebuilt and independently verified;97packaging tests PASS. No live deployment authorized. The remaining full-plan work is independent wilderness/Phoenix/combat-log/trophy qualification, actual64maps, final combined performance/recovery, actual devices and separate deployment review.

The approved batch consumed eight runs,158.62seconds (cumulative5565.05/cap5957.79). Its eight-run limit is exhausted even though392.74seconds of aggregate allowance remain; do not silently authorize further runs or unrelated scopes from that remainder.


## Current-source reconnect and auction update — 2026-10-27

Approved reconnect implementation is now wired behind a closed qualification gate. Actual native accepted-hit departure/account fence, explicit simulated-account rebound protocol, original-location grave with new actor inventory/equipment, one bounty payout and clean tagged shutdown/stopped restore passed. This explicitly excludes authenticated reconnect and restoration of the disconnected actor's original offline inventory. Those require phone/iPad clients. Native source/staged-pack manifests are archived separately.

A source/runtime integration test reproduced and fixed arena death life-sequence gaps blocking the next wilderness payout. Recovery-account fencing also initially blocked its own death settlement; the internal exception is now restricted to an exact verified pending-death/consequence/life/issuer, with negative authorization tests. New native Grave safe-floor rejection exposed preview-only isSolid in the stable API context; a conservative known-full-cube fallback passed actual retest. Unknown/fence/liquid floors remain held.

All24auction rewards have fresh current-engine native delivery/full-inventory/cold replay and actual partial/post-native-write failure proof. The exact stopped snapshot restored all24physical rewards and retained uncertain claims without duplicate writes. Only then was the auction certificate regenerated from new source/capture/restore receipts; older certificate/helper/evidence retained. The new verifier binds capture/restore pairing and restore dependencies/fault proof, with three additional tamper tests.

Current source checks622core/463gameplay/15runtime suites, all181compatibilityJavaScript tests/41compatibilityPython tests and100packaging tests PASS. A broad compatibility run first exposed an outdated bank VM loader and a ground-drop expectation from the superseded grave design; tests now load actual recovery modules and verify direct owner-inventory transfer, no dropped-item event and empty-grave removal. No test was dropped. Packaging initially rejected the stale compiled helper after the new certificate; rebuilding corrected this expected source/artifact mismatch.

Current development mainSHA5c370c840032e9e15720cc7f50c4fa28b78eb41da813e015037ff7c976ac7cf2; four economy archive variants independently match. The development receipt binds173source/pack inputs, including the new modules. Five compatibility overlays independently match39manifest/script/item files; original publisher archives unchanged and no test-only GameTest dependency/import shipped. These are development consistency results, not completed full release or live deployment.

User superseded live maps with a locked ServerDay0 terrain snapshot of the FINAL launch world AFTER their arena/bank/plaza setup, before players start. Actual64map alignment/population/locking remains pending; no test-world snapshot substituted. User explicitly accepts missing25ms target; retain50ms p95/57ms max/16-account transfer fixture limits. Remaining power/Absorption/selective sound gaps, real client QA, final combined backup and deployment review remain open. See PHONE_IPAD_ACCEPTANCE_20261027.md in the remediation execution directory for the actual-client checklist.


### Phoenix / Silent Stalker qualification — 2026-10-27

Phoenix approved Absorption policy passes native installed-handler tests, including Totem priority, charge preservation while Absorption is active, subsequent four-red-heart activation and durable spending/recovery. See `../colosseum-fix-implementation-2026-10-26/NATIVE_APPROVED_PHOENIX_PASS_20261027.json` and its source manifest.

Silent Stalker native prototype found and fixed an OFF restoration defect: removing its group did not restore default movement vibration emission. Explicit owned normal-movement group now restores it. Pinned server rejects the documentation's dotted sound component spelling; accepted underscore spelling retained after preserved failed retry. Corrected native walking/control/on/off test passed sensor powers6/0/6/6, actors walked>5blocks. See NATIVE_SILENT_MOVEMENT_RESTORE_PASS_20261027.json and source manifest in the same evidence directory. Six generator tests and four eligibility tests pass. Separate TEST pack regenerated; **not production integrated**. Audible footsteps, unrelated actions, real-client compatibility and automatic live license activation are still unqualified; a sensor reading does not establish audio silence.

All24 auction capture/failure/stopped-restore proofs refreshed using actual minimal engine/reward dependency closure; source-bound qualification regenerated after proof. Development packages rebuilt and four archives independently checked against current mainSHA05c99c42a9d18a496abfc53fb6b4a6757e1d1fbe0c71231f07d8d4ed67e2a9ff. Build/pack validation/dist checks and100packaging tests pass. No live deployment. Existing overall client/map/combined release gates remain.


### Streak cosmetic gaps resolved — 2026-10-27

White wind entitlement now has a packaged movement-only renderer at streak3+. Flame aura now follows the same arena/admission/unknown-zone suppression instead of the previous unconditional wanted-player branch. Two additional regression cases bring gameplay tests to466PASS;100packaging tests pass. Actual native Phoenix regression rerun after shared-module change passes with new source manifest; old proof retained. Development packages contain the new RP assets and mainSHAce2d374a13a079dfcc31f1e3ea2f0dc34f517205e4bcd8e8ea5f44cc24967046 (175verifiedinputs). Particle appearance still requires client observation, not inferred from JSON/packaging. No production Silent Stalker override or world deployment.


### Remaining native power port check PASS — 2026-10-27

Fresh actualnative melee samples verifiedtier4noignition, tier5FlameStrikesrealburnhealth13→12, tier7fallingcritical30tickSlownessplusburn8.5→7.5. ProductionBedrockportsused; nativePlayer-privateparticleAPIaccepted. Exactbundle/source manifest retained as NATIVE_REMAINING_POWERS_PASS/SOURCE_20261027.json undercolosseum-fix review. This isport/meleeintegrationevidence, notclientprivacy/renderingornewinstalledfinancialPvPauthorizationproof. FirstapprovedrunPASS; targetedretryunusedandnotneeded. No productsourcechangedorworlddeployment.


### New flat manual-client world deployed — 2026-10-27

Userauthorizednewflatworldonlyandallcurrentpacks;oldtestworld/packagesuntouched. See../flat-framework-test-2026-10-27/README.mdandALL_UPDATED_ADDONS_AUDIT.json. Actual9BP/10RPstack,39currentoverlayfiles+7dedicatedVCMCfilesmatch;16milestonesincurrenteconomy. EconomyBP/RPversion1.0.2cache-refresh,gameplaymainunchanged;separateSilentStalkerprototypeONLYnewtestworld/defaultOFF. FlatgrassY3/spawn0,4,0verified. TwoOPaccounts,25%sleep/25slots;bankmaintenancerequiressetup. Finalcleanstoppedpairedbackup+independentfile-restorehashesverified;noclaimofactualclientgameplay/native-restored-fullstack. Currentprivateendpointioans-imac-pro.tailf1f04e.ts.net:443healthy200TLS;serverrunning. Overallreleasegatesremainopen.
