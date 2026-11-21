# Bank runtime hardening report

Scope completed in the isolated `runtime` snapshot. No production workspace edits, workers, Docker/BDS commands, installation, deployment, server restart, or final-task notification occurred.

## Changed files

- `server-addons/economy/src/runtime/bank.ts`
- `server-addons/economy/src/runtime/bank_storage.ts`
- `server-addons/economy/src/runtime/bank_protection_bridge.ts`
- `server-addons/economy/src/gameplay/storage_builder.ts`
- `server-addons/economy/tests/bank/mock_minecraft.ts`
- `server-addons/economy/tests/bank/bank_runtime_test.ts`
- `server-addons/economy/tests/bank/bank_v2_test.ts` (new)

## Behavior

Native storage now validates all 60 units / 20 owner domains / three units per domain, unit and stall identities, facing, paired axes, unique coordinates, upstairs bounds, separation, and unobstructed front approaches. Registry checksums and authoritative source-layout fingerprints detect stale or corrupt registration. Manual builder relocation remains supported: identities/facing stay fixed, relative coordinates and front access move together. Failed target validation does not write a registry or place blocks. An interrupted pair prevents automatic retries and additional building; existing stock is never adopted or cleared. Both halves must report 54 slots. Repeat completion of an already READY pair preserves stock. READY reads also verify floor, lid and front access.

All retail, storage and automation preflights run before claim creation or block effects. Stalls are installed before native storage. Setup remains closed through the delayed joining check and protection handshake; completion messages now match the actual result. Retail obstruction, the final storage destination being blocked, or extraction mechanisms abort with no placement. Native automation surveys use bounded 16×16×16 queries, require loaded chunks, and include rails and hopper minecarts. Player rail/hopper-cart placement is denied within the extraction buffer, including maintenance operators.

Fresh placement uses `layout.name` exactly, enabling the packaging agent's sanitized `economy:bank_empty` asset. V2 manual registration requires eight unique certified structural anchors, twenty stall identities, and storage geometry before persisting bank state. Existing occupied banks are not silently replaced or registered by an empty-volume survey.

Protection readiness requires fresh, server-origin acknowledgements from both addons. Player/entity/block-origin spoofing is rejected; negative acknowledgement revokes readiness immediately; stale/future timestamps are rejected. Corrupt storage registries now cancel protected block breaking rather than throwing before cancellation. Staff interactions are denied immediately, unauthorized upstairs players return on the next tick, and a blocked safe landing closes trading instead of teleporting into an obstruction. The physical teller gate remains eight blocks in 3D, same dimension, public floor, healthy storage and no maintenance.

## Interfaces and integration

Existing callers remain compatible. `readStorageRegistry(state?, expectedPairs?)`, `storageReady(state, expectedPairs?)`, and the `BankChestEscrow` constructor accept optional expected-pairs validation. Parent should pass `BANK_LAYOUT.storagePairs` as the constructor's third argument in `runtime/platform.ts`; bank.ts already passes it to its checks.

`BankLayoutConfig.registrationAnchors?: readonly BankOverlayBlock[]` matches the packaging agent's generated `{x,y,z,typeId}` anchors. V2 requires at least eight. The registry's existing version1 format now requires a checksum on read; this is safe for the newly staged, never-deployed registry. An older experimental checksum-less registry is deliberately held for review, not silently adopted.

Parent confirmed vendor negative acknowledgements are implemented independently. No vendor files were changed here.

## Verification

- Repaired baseline harness: `node server-addons/economy/tools/bank_check.mjs`, exit0, 16/16 existing tests pass (`results/bank-baseline.log`).
- Final bank suite: same command, exit0, **38/38 tests pass across three suites** (`results/bank-v2-final.log`). Includes actual generated 60-pair layout validation, obstruction/fault cases, manual relocation and occupied-repeat safety, stale registry, protocol spoofing/expiry/revocation, commissioning ordering, staff protections and teller reach.
- `node server-addons/economy/tools/check.mjs typecheck`, exit0, strict production TypeScript passes (`results/typecheck-final.log`). Intermediate failure logs retained; the only new compile error was closure narrowing of optional overlay, fixed before final verification.

## Remaining qualification

These are mocked runtime tests, not a new Bedrock run. The prior exact-engine chest probe remains the evidence for native 54-slot alias behavior. Real-engine commission/restart/unload checks, full-stack addon handshakes, form rendering and two-client protection tests remain required. A physical locked-door block, recovery tooling for interrupted construction, legacy migration, and template export are outside this bounded task. The current guard enforces staff access but does not claim a universal pre-teleport cancellation hook. Native survey/registry checks need the planned performance qualification under actual load; no speed claim is made.
