# Current-source native reconnect and auction verification

2026-10-27. Direct Codex, no workers/live deployment/account changes. Implementation amendment already approved. This requests only native test count/scope within the existing runtime cap.

## Resource scope

Shared ledger actual5645.86seconds; approved cap5957.79; remaining311.93including required140second cleanup reserve. Earlier8run and5run grants are exhausted. Request at most **four additional disposable runs**, each timeout<=40seconds, under the SAME cap/ledger. Four timeouts plus reserve total300seconds; actual charges/checks still control dispatch, including stop/copy overhead. Stop if the next timeout+140reserve cannot fit. No cap increase/reset/other campaign. A targeted retry consumes one of these four attempts and may leave another case unverified.

## Prepared cases, order and ownership

All probes are test-only in `server-addons/economy/tools/bedrock/`; runner/receipts in `reviews/colosseum-fix-implementation-2026-10-26/`.

1. `--combat-log-capture --capture-backup`: actual installed financial/combat listeners and original publisher Grave BP/RP/current overlay. An actual authorized hit tags a native simulated player; actual before/afterleave events record original location and block account spending. A **fresh native actor is explicitly bound to the test account** to exercise the server reconnect protocol, real new actor inventory/equipment, native death, original-location owner grave, one bounty payout and account release. This does NOT certify authenticated reconnect or restoration of the disconnected actor's offline inventory; the disconnected actor has no nonportable test reward items. A second player remains genuinely tagged/online through clean server stop to test shutdown cancellation. Keep handlers/player sessions/pinned test clock active until the owned clean-stop collector; do not disconnect/reset them before capture. All actual stack metadata/financial result stored for restore. Four-CPU/four-GB/pinned image/lock/watchdog unchanged.
2. `--combat-log-restore BACKUP`: restore exact stopped world/BP/RP/config. Verify original grave owner/items/metadata, completed root, no repeated payout, no new penalty for tagged shutdown player and no duplicate legacy consequence. Do not impersonate old native IDs to collect items. Authenticated phone/iPad reconnect remains an independent gate.
3. `--auction-current --capture-backup`: freshly bundled current engine, all24 exact physical reward preparations/deliveries, full-inventory refusal and cold replay. Also run real partial-delivery and post-native-write save failures in an explicitly separate TEST ledger namespace, retaining blocked claims/no repeated native writes and one physical sword. Capture stopped world/current probe BP/config (empty RP set explicit because reward fixture uses vanilla items); this is not the full release pack set. Preserve all prior receipts/certificates.
4. `--auction-current-restore BACKUP`: verify all24 original physical rewards after clean stopped restore and no redelivery; reload the isolated uncertain-claim namespace and prove neither interrupted/partial claim may write again. Only after successful evidence/source inspection generate a new source-bound auction certificate from these actual runs; never hash-refresh against old results.

## Self-review and acceptance

- Default `combatLogPort.isQualified` remainsfalse. Explicit test readiness is not production certification. Actual authenticated/account ownership and old offline inventory restoration require real phone/iPad clients; no simulated actor rebinding claim substitutes for that.
- Verify actual beforeleave/shutdown signals exist on pinned runtime. Missing events or wrong order fail the campaign, not a manual successful callback substituted into the native receipt.
- Core recovery and Grave have separate saved intents; ambiguous execution stays held and cannot trigger another death. Grave recovery stays locked until actual custody and native unlock readback. Monetary payment ACK uses a verified pending-death/root receipt, never an item message alone.
- Core regression reproduced/fixed arena death receipt gaps and tests622core/463gameplay/15runtime suites. New pending-account fences changed engine and financial gateway; old auction certificate is correctly stale. Do not weaken that build gate.
- Archive actual failed runs/logs/charges. Successful evidence binds exact esbuild inputs and staged publisher/overlay/script/manifest files; inspect host errors and native warnings as well as receipt flags.
- Freeze product source during qualification; a correction invalidates affected source proof and consumes a retry. Snapshot original receipts before replacing any current certificate paths. Rebuild/distribution checks follow successful proof; otherwise retain explicit failed/unqualified status.
- Fixed ServerDay0 maps, other powers/Absorption limitation, human device acceptance and separate deployment review remain open.25ms timing target is non-blocking by explicit user decision; no extra performance search is authorized here.
