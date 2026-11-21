# Required bank/economy acceptance cases

Moved intact from combined-plan section 10.2, with the approved lottery allocation replacing prior burn-only expectations. These cases remain mandatory alongside all-systems lottery/milestone/map cases. This is a test plan, not executed evidence.

### 10.2 Comprehensive Acceptance Scenarios
1. **10,000 Successive Sales on Single Template**: Executes 10,000 purchases against 16-carrot template; verifies bounded `stall.lotIds` (max 20 active), exact carry modulo 20, 20 receipts in account snapshot, and $C + J + L + B = 10R$ conservation.
2. **162-Slot Bulk Stock Return**: Closes stall with 162 buffer slots; verifies single `StockReturnRecord` manifest, stack-by-stack teller withdrawal, full inventory handling, and release after container vacancy.
3. **Free Online Transfers Across Territory**: Validates card UI, `/economy:pay`, `/pay`, `!pay`. Overworld sender succeeds, outside territory fails cleanly, recipient online in Nether/End receives funds. Recipient cap includes `ownHeldJobRewards`.
4. **Public Announcement Pump & Crash Tradeoff**: Emits styled `[Market]` chat. Crash injected after `ATTEMPTED` storage write; verifies announcement dropped upon reboot without repeat spam.
5. **Receipt Byte Budget Verification**: Serializes account with 20 receipts, tax carry, and unread counters; verifies account strictly $< 30,000$ UTF-8 bytes and each receipt $\le 1,024$ bytes.
6. **Teleportation & Movement Boundary Ejection**: Simulates pearl/chorus/direct warp into staff zone ($z < 14$) and upstairs ($y \ge 6$); verifies 1-tick ejection to public concourse and modal execution-time form refusal.
7. **Job Delivery, Multi-Slot Fulfillment & Collection (B1)**: Full bundle 128 carrots fulfilled across 2 slots into poster chest. Verifies slot fingerprints, intent on `econ_job`, debit from fulfiller, credit to `pendingCoins`. Poster collection preflights personal inventory for whole-delivery pickup.
8. **Job Reconciliation Gateway Outcomes (B1)**: Crash after `DELIVERY_INTENT`. DISMISS/RESOLVE refuses operation and routes to typed reconciler. Tests all 3 outcomes: proven full delivery settles once; proven no effect restores `OPEN` or refunds on expiry; partial delivery holds with slot fences.
9. **Worst-Case BDS Persistence Latency Benchmark (S2)**: Benchmarks maximum declared envelope (20 receipts, max accounts, 1,000 lifecycles, 162 buffer slots, 54 job slots); verifies the total-transaction/notification targets from §2.1, with zero watchdog timeouts; no guarantee of direct disk flush is inferred.
10. **Dual Schema Migration & Paired Backup Restoration (S3)**: Verifies offline paired backup procedure. Atomically migrates schema v1 and v2 worlds to v3; verifies invariant $C + J + L + B = 10R$ after multiple post-migration commits.
11. **Withdrawal Fee on Ambiguous Delivery (S1)**: Tests 64-diamond withdrawal with simulated 40/64 partial delivery. Verifies 704 coins debited ($11 \times 64$), 64 coins allocated to the lottery pot; no new withdrawal burn, reserve decremented by 64, quarantine created for remainder, and no second fee on recovery.
12. **Gross 1 Sale with Remainder 19 (P3)**: Executes gross 1 sale with `marketTaxRemainder = 19`. Verifies tax 1, net 0, pending increment 0, receipt recorded, and public advancement announcement broadcast.

---

### 12.1 Automated Verification Gates
1. **TypeScript Typecheck & Unit Tests**: Full pass of `npm run typecheck` and `npm test` across economy suites, with compatibility suites invoked separately. Packaging pipeline: `build` $\to$ `validate:pack` $\to$ `package` $\to$ `verify:dist`.
2. **Persistence Fault Injection**: Tests verifying dual schema migration from v1/v2 to v3, checksum validation, descriptor mismatch fail-closed behavior, interrupted multi-slot moves, and crash recovery with retained generations.
3. **Early Worst-Case BDS Persistence Benchmark (S2)**: Execution of Stage 0 benchmark verifying the frozen declared-envelope and total-transaction/notification targets in §2.1. No performance result is asserted by this document.
4. **Packaging Self-Test**: Execution of `python3 server-addons/economy/tools/prepare_bank.py --self-test` ensuring structure digest matching and manifest integrity.

### 12.2 Disposable Server & Manual Client QA
Upon completion of automated verification, runtime assets will be qualified in a disposable BDS world:
- Fresh structure placement and 6-stage commissioning.
- Multi-client trading, 128-item job delivery across multiple slots, and poster collection.
- Verification of 20 receipts rolling window and public advancement-style sale broadcasts across two connected clients.
- Verification that non-OP players cannot break blocks, open unauthorized chests, or enter staff areas via pearl or chorus fruit warps.
- Manual client visual QA checklist covering floating nametags, board readability, and commit-only sound/particle effects (labeled as pending until executed on physical clients).

