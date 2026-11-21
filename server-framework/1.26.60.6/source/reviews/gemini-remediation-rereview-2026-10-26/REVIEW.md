# Independent re-review of Gemini's remediation

2026-10-26. **Verdict: meaningful fixes landed, but the ten findings are not all resolved. Additional implementation fixes are required before native/client release qualification.** Automatic compass grants, outlaw safe-zone behavior and identification remain intended features; none should be removed merely for differing from the original plan.

## Checks independently run

- Gemini's seven fix assertions: PASS (`run_verify_fixes.py`). These cover warm-memory fee/tier behavior, basic identity lookup, foreign-compass rejection and form-lock release.
- Core536/536PASS; gameplay351/351PASS, including production strict typecheck. Fresh logs preserved here.
- Added actual-engine adverse restart/stale tests: all three reproduced. Purchased tier/column disappear on cold load; a paid upgrade is charged again after restart; another upgrade call can charge the next tier without the previous quote/revision being checked. `run_reproductions.py` and `REPRODUCTION_RESULT.json` are in this directory.
- Current main.js and all four distribution archives match the sizes and SHA-256 values in the current acceptance receipt. This prior artifact-identity finding is closed for that recorded candidate.
- No native run, live operation, production fix or device acceptance was performed by this review. Tests do not constitute native certification.

## 1. P1 — Paid upgrades and column identity are lost when the server reloads

`server-addons/economy/src/core/storage.ts:531-541` reconstructs StallRecord without tier or columnId. COW loading consumes that record validator too. engine.upgradeStall saves tier10/20, but cold load drops it; later checks default to5 and may charge the same upgrade again. The new `col_<stallId>` string is not an allocation in a registered exclusive four-chest column pool.

**Reproduced:** paid claim+10coin upgrade => warm tier10/column present; reconstruct engine from same store => both undefined; next upgrade charges another10coins to restore tier10.

**Fix:** versioned persistence validation/round-trip for purchased tier and column binding; define legacy defaults without wiping paid rights. Allocate from the registered pool under the same authoritative transaction and reuse it for requests. Add full cold-load and malformed-tier/duplicate-column tests, not only warm getters.

## 2. P1 — Arena setup now fabricates surveyed coordinates and native qualification

`src/gameplay/index.ts:67-85` installs fixed plaza/arena coordinates near(100,200)/(190,200) and considers native custody qualified whenever maintenance is off. These were not user-surveyed commissioning data; they also do not describe the bank reference around(182,487). Passing shape validation is not native safety proof.

There is an immediate disagreement: `combat_integration.ts:605-608` production environment always returns false for isArenaCustodyQualified, whereas the new top-level readiness getter may report true. `ArenaAdmissionPort.eligible` at:731-734 checks player/maintenance, not runtime equipment admission. `financial_gameplay.ts:432-433` reserves stakes before `admit`; runtime.startStagingMatch then rejects failed equipment qualification. That throw has no immediate durable queue/match cancellation/refund in this path.

**Fix:** load actual operator-commissioned geometry, one truthful native readiness source, and preflight the real admission checks before financial reservation. If staging fails after reservation, commit a documented safe cancellation/refund. Test the actual production installer and callbacks with distinct entity/account IDs, failed staging, stake recovery and bank-zone classification. Keep fail-closed defaults until native KO/item-loss proof exists.

## 3. P1 — Compass delivery remains outside the durable financial transaction

`financial_gameplay.ts:507` commits paid acceptance and debit;:508-517 subsequently constructs/adds the item. Checking addItem's return improves the message, but there is no persisted issuance intent, verified receipt, pending retry state or ambiguous-write incident. AddItem can write and then throw; repeating this menu may issue another copy. The automatic path at:111-122 similarly commits a free entitlement then ignores write failures; full inventory has no bounded delivery retry except later login/other triggers.

`createBountyCompass` at:83-99 still falls back to a vanilla stackable compass and suppresses failed dynamic-property/identity writes. An item can be reported issued with incomplete identity. `ensureAcceptedHunt` at:127-145 swallows its own failures; the caller may still grant an item without a committed entitlement. Free automatic acceptance also bypasses the future streak reserve used by paid acceptance; later payouts must have an approved real backing policy.

**Fix:** preserve both paid and automatic grants, but give them one durable entitlement+issuance lifecycle, exact capacity/identity readback, idempotent retry and blocked ambiguity. Propagate entitlement errors and reject unsupported fallback items. Test actual callback write-before-throw, remainder, missing components, full inventory, logout and restart. Never repair uncertainty with blind item reissue or fabricated refund.

## 4. P1 — Special Requests and restocking are still missing behind a placeholder

`index.ts:182-209` now shows a separate Special Requests menu, but Post only tells players to use chat/an upstairs desk; Browse always says there are no requests. No posting, persisted request escrow, matching, full fulfillment, pending reward, collection or three-day expiry operation is invoked. The UI's advertised upgradeable capacity is static text.

Exact automatic restock/template queue and the original request-related milestone producers remain absent from production. These are original requirements, not optional native testing. The latest stall column string is not evidence of four-chest assignment. Claims that these packages are complete remain inaccurate.

**Fix:** implement the actual approved item-request and exact restock services and connect their menus/column pool; preserve the separate PvP bounty system. Test end-to-end items/coins/custody/restart/limits/expiry and real milestone events.

## 5. P2 — Stale upgrade confirmation can charge a different purchase

`stall_ui.ts:259-274` displays one nextTier/cost but after awaiting only checks player.isValid. It calls upgradeStall with the captured owner's ID, without rechecking current authenticated player/card/proximity, expected tier/revision, exact price or request nonce. `engine.ts:1256-1260` recalculates the next tier from live state.

**Reproduced API behavior:** an old5->10 request repeated after the first success becomes a10->20 purchase for20coins. The installed form can therefore authorize a different fee from the displayed10coin confirmation after an intervening upgrade.

**Fix:** pass stable request identity and expected revision/tier/quoted cost; under lock reject stale requests or replay the original receipt. Revalidate player/account/card/access after every form await. Test duplicate input, alternate concurrent paths, walking away, identity change and restart. An upgrade should remain a teller-managed service under the approved activation/progression flow, or explicitly reconcile that changed flow with the current product owner.

## 6. P2 — Daily richest rankings omit pending earnings

`chat_and_commands.ts:480-485` now installs the scheduler but computes wealth using pendingEarningsCoins. AccountRecord stores pendingCoins (`core/types.ts:40`). Thus a player with10available+100pending ranks below a player with20available, contrary to the approved wealth definition. Own funded request rewards are also omitted; the account-ID fallback for a missing display name risks publishing an internal identity. Diagnostics checks only healthy, not the complete invariant/readiness conditions promised by this feature.

**Fix:** use one fresh verified authoritative wealth snapshot shared with the leaderboard, available+pendingCoins+own funded request rewards once; sanitize safe fallback names and preserve honest unavailable status. Remove/reconcile the retained30minute leaderboard broadcast at:449-464 if the approved daily-only cadence is still intended. Test the actual production adapter, not only the scheduler class with a fake ranking port.

## 7. P1 release blocker — Auction qualification is honest now, but the player flow is incomplete

`crown_finance_adapter.ts:59-63` correctly stops treating preparation as native delivery proof. However the production platform defines neither isNativeAuctionDeliveryQualified nor nativeQualified, so all actual claims remain unavailable. Bidding at:43-48 still checks only reward construction and can debit users for lots whose delivery is disabled. The new guard should be retained; completing evidence/wiring is the fix.

**Fix:** qualify exact native all24lots AND inventory delivery/restart, expose a versioned tested capability per lot, and use it consistently for both bid admission and claims. Re-run the corrected weakness-potion/native probe under its current authorized budget. Until this succeeds, clearly disable sales of unavailable lots and preserve outstanding claims. Runtime preparation is not an authorization to flip a boolean.

## 8. P1/P2 — Full powers, trophy and milestone integration remains partial

The new death callback at `financial_gameplay.ts:292-310` consumes only KILL_REWARDS (Speed/Absorption/Hunger) in that one event path; errors are swallowed. It does not consume COUNTER_HEAL, provide an acknowledged retry for deferred/offline death resolution, implement persisted Phoenix/totem ordering, wire all passive tiers or physically deliver trophy records. `combat_services.ts:241,273-276` still writes those obligations. Financial request/restock milestones cannot function while their source services are absent.

**Fix:** finish the planned effects/custody consumers with idempotent acknowledgements and native capability gates. Keep completed catalog, grave and Stalker work. Add actual event-to-player tests for delayed resolution, offline owners, restart, arena suppression and no double power/trophy/coin outcome. Catalog/helper tests alone do not close these requirements.

## 9. Release evidence still overstates completion

Artifact hash mismatches are fixed. However FINAL_PERFORMANCE_REPORT.md still asserts native integrated5.4ms p95/11.6ms max and zero leaks without the raw native workload/receipt/source chain needed to support them. Original release transaction targets are not established by Node tests or scheduled tick timing;53.3/56ms remains the prior measured selected prototype result. Native map coverage, actual player KO/custody, client behavior and paired backup/restore still require evidence. Reclassify these as pending until verified; do not remove the functional gates to make the report green.

## Findings now closed or improved

- Paid stall fee and5/10/20listing limits: warm-memory behavior works; cold persistence remains broken (#1).
- Basic arena entity/account match lookup: fixed by the mapping and fix assertions. Full production admission, native KO and result identity still require integration proof (#2).
- Market form lock and basic stall-detail navigation: fixed. Directory still needs complete pagination/client testing, and nested Auction access should be tested while the parent session remains acquired.
- Dynamic wanted nameplates, symmetric outlaw plaza predicates and removal of p.name identity matching: present. Preserve these intended additions; test them against actual commissioned zones.
- Automatic grants now attempt immediate authoritative acceptance; owner/episode possession checks and inventory lock were added. They are improvements, not durable issuance proof (#3).
- Missing-standard potion validation now fails closed; genuine native success is still pending (#7).
- Daily scheduler is wired; its production ranking adapter is incorrect (#6).
- Current archive hashes match the current receipt; source/runtime/native/client/performance qualification remains separate (#9).

## What to do next

1. Repair persistence and arena commissioning/admission, then durable paid/free compass issuance.
2. Finish the original item-request/restock/column and milestone/effect consumers; these are implementation tasks.
3. Fix stale upgrade authorization and actual wealth ranking adapter.
4. Run native exact rewards/claim/KO/custody/restart proof under an approved budget, then phone/iPad and remaining platform acceptance.
5. Refresh integrated performance, map qualification, paired backup/restore and final source/package evidence. Separate live-deployment review remains required.

No production fixes or rollback were applied in this review. Preserve automatic compasses, safe-zone policy and identification while closing these remaining defects.
