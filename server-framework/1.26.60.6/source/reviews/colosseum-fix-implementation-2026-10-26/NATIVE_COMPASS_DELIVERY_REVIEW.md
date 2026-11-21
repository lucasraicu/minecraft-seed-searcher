# Native compass delivery acceptance

2026-10-27. Direct Codex. Prepared; **not executed or qualified**.

## Objective and files

Qualify the actual `financial_gameplay.ts` compass creation/delivery and automatic
login producer against native Bedrock containers and the persisted financial root.
The prepared probe is `tools/bedrock/native_compass_delivery_probe.js`; the existing
bounded native runner now has a mutually exclusive `--compass-delivery` phase.
No production feature changes, live deployment, world remodeling or account switch.

## Acceptance

1. Deposit real fixture diamonds, including the 1,280-diamond Treasury deposit.
   Paid hunt acceptance charges once; full inventory preserves a pending delivery.
2. Free a slot: deliver exactly one custom compass, verifying native inventory
   lock, keep-on-death and owner/target/episode/license metadata.
3. Reload the root into a fresh engine: delivered status prevents another item.
4. Wrap a real native container to throw before a write and after a write. Both
   uncertain outcomes remain held; retry neither writes again nor charges again.
5. Reload a saved pre-write INTENT: no blind delivery.
6. Install the actual automatic-login producer against a funded target and an
   explicitly seeded Rampage profile. It must establish a free accepted hunt and
   delivered issuance, with no coin debit. This does not prove the five-kill trigger.
7. Check native offhand identity and exact episode/license removal; preserve an
   unrelated vanilla compass. Six required receipt checks must pass.

## Self-review and limits

- Only the latest reloaded engine may publish after the interrupted-write phase.
  Earlier engines are not reused after it. Read-only cold reload is not a stopped
  server-process restart; process restore remains a separate acceptance requirement.
- Exceptions around the real native addItem call are deliberate fault injection,
  not claims that the game naturally throws in those exact places.
- The financial clock is explicitly pinned to a non-grace fixture time. No schedule,
  DST, authenticated client connection, UI or rendering qualification is implied.
- This does not prove death/grave portable-item behavior or native inventory locks
  through client attempts. Those remain separate device/native checks.
- Failure stops the phase; do not convert missing native support into a mock PASS.

## Resource decision needed

Current cumulative use: **5,057.22 seconds**, existing cap **5,257.79**, remainder
**200.57 seconds**. One run with a 40-second timeout plus the retained 140-second
cleanup reserve fits. **No increase is proposed.**

The last approved amendment says “Disposable Phoenix recovery, effect ownership
and arena damage handling tests only.” Explicit approval is needed to apply this
remaining allowance to this compass acceptance phase. Until recorded as a
`compass-delivery-v1` scope approval, the runner rejects execution.

Built successfully with pinned Node20/esbuild; dry-run resolves the pinned image,
source bundle and existing shared ledger without starting a container.

Proposed command after scope approval:

`python3 reviews/colosseum-fix-implementation-2026-10-26/native_capability_check.py --compass-delivery --timeout 40 --execute`
