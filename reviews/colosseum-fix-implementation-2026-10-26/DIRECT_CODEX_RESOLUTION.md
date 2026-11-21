# Combat correction implementation and remaining integration

2026-10-26. The user selected direct Codex completion after Gemini returned an individual quota error. No new Gemini jobs were dispatched after that choice. Running runtime job `5fcaafab5a65` was cancelled; its partial source was inspected and corrected directly, not accepted as a successful worker result. Historical review/reproduction files remain intact.

## Implemented corrections

| Finding | Current result |
| --- | --- |
| F1: fake or disconnected commands | Missing UI callbacks cannot announce queue/purchase/post/refund success. Actual combat chat commands report unavailable, including when qualification flags are supplied without real services. Actual financial transactions, schedules and live leaderboards still need the shared authoritative gateway. |
| F2: restricted health writes | Pre-hurt updates the cache and cancellation/evidence only. Native health restoration has one deferred owner. Production-shaped tests exercise the actual subscribed adapter and verify no synchronous native health writes. |
| F3: volatile or prematurely cleared recovery | Added durable non-monetary transport and `CombatLifecycle`, loaded before event registration. Version 2 persists full restoration records and stable IDs. Reconnect lookup does not claim restoration or erase evidence. Only qualified, verified, identity-matched receipts acknowledge effects, followed by durable publication. Partial acknowledgments retain remaining obligations. Actual grave/payment/full-item restoration consumers remain unqualified and absent by default. |
| F4: false draws and post-match damage | Resolution uses explicit nonnegative integer tick identities, per-match history and genuine final opposing elimination. A surviving 2v2 fighter preserves a decisive win. Protected nonlethal GG damage is cancelled. |
| F5: equipment admission/writeback | Both staging and active admission require qualified readable/writable custody and valid snapshots. Snapshots are cloned, queued restorations retain their preimages after match cleanup, and native equipment writes use `setEquipment` plus readback. Malformed/cross-player preimages are rejected. Full preservation of broken items, swaps, consumables, enchantments and all custody semantics still requires native qualification; the default production capability remains false. |
| F6: uncommissioned activation | No sample world coordinates activate by default. Commissioning, bank diagnostics/maintenance, geometry/dimension/timing, required event capabilities and recovery health are checked. Geometry is copied/frozen, registration failures roll back subscriptions, and repeated installation does not duplicate subscriptions. |

Deferred effects carry the originating player session. The production interval cannot bypass the guarded effect flush; a stale or missing session retains the failed/unprocessed queue and fences the installation. Reconnect callbacks also verify the current player incarnation before invoking a consumer. Offline arena participants retain recovery obligations instead of receiving native GG effects.

## Recovery contract and limits

- `CombatLifecycle` owns one synchronous `CombatRecoveryStore` per namespace. It stores markers only, never balances, escrow, payouts or physical item custody.
- `CombatRecoveryActions` is an explicitly qualified consumer interface. Consumers must durably deduplicate by stable consequence ID across restarts. No production consumer is invented or enabled by this patch.
- A callback attempt, missing callback, undefined receipt or reconnect lookup is not proof of completion. Exceptions, mismatched/stale receipts and ambiguous publication fence the lifecycle.
- The transport checks slot/root versions, size, checksums, readback, exact known root identity and monotonic sequence. Reentrant operations are rejected. A cold restart with remaining slots but a missing root cannot reseed an empty registry.
- This is not cross-process compare-and-swap and cannot independently detect restoration of an entire old world backup. Qualified external consumers and the authoritative financial journal must retain their own replay protection.
- Native health, inventory, grave and device behavior has not been qualified by Node ports. The production feature remains closed until those capabilities and actual financial services exist.

## Verification

Direct acceptance currently includes 184 runtime tests (16 legacy, 9 lifecycle, 44 transport, 69 combat, 46 tracker), 325 gameplay tests, 136 bank tests, strict typecheck, and eight independent corrected reproductions. Lifecycle tests execute a genuinely fresh Node process against file-backed storage, preserve partial obligations, reject stale receipts/sessions and cover publication failures. New combat tests cover timer/session bypass and queued equipment restoration after cleanup.

`INDEPENDENT_REGRESSIONS.json` is the corrected reproduction receipt. `KNOWN_REMAINING_REPRODUCTION.json` preserves the previously observed monotonic-load defect and records its correction. `FINAL_CHECK_RECEIPT.json` records the full check exit and source stability; consult it rather than treating older passing totals as a current full-suite result. The separate storage integration changed concurrently and initially failed new migration/recovery tests; its source was preserved. A later stable snapshot passed the complete suite: **474 core, 184 runtime, 136 bank, 325 gameplay, 32 packaging and 21 pack checks**, with strict typecheck PASS. Local build, pack validation, packaging and distribution verification PASS; arena/bounty assets and compiled bundle match inside all three BP-containing archive formats. The financial owner then changed core storage/engine/types again. `FINAL_ARTIFACT_RECEIPT.json` therefore marks the artifacts provisional and records the drift; all combat-owned sources still match the passing test snapshot. No release claim follows from these checks.

## Remaining work

The separate shared storage development integration has a recorded approval to proceed while original release performance targets remain. This combat correction did not modify its financial source. Actual bank-backed queue/wager transactions, bounties, tracker purchases, lottery schedulers/claims, reward notifications and native consequence/custody consumers still require that shared integration and qualification. Do not describe all original 11 findings as closed, deploy this expansion, or replace absent financial services with mocks.

No live world was changed. No commit/push, account switch, new native performance campaign or completion notification was performed.
