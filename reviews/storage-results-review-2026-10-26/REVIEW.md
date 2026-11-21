# Storage performance campaign review

Reviewed 2026-10-26. **Not approved as a safe winner or a completed qualification campaign.** Useful Node screening and native measurements were delivered, but the proposed ABCE implementation has demonstrated correctness defects and all three native runs fail the existing latency gate. This review changes documentation/diagnostics only; no financial source, running server, world, budget, or optimization defaults were changed.

## Findings

### 1. [P1] Factor E accepts invalid liabilities rejected by the full validator

Evidence: [incremental job summation](../../server-addons/economy/tools/qualification/cow/gateway.mjs:179), [full validation](../../server-addons/economy/tools/qualification/cow/gateway.mjs:332), [reproduction](REPRODUCTIONS.json).

Starting with a valid 10-coin funded job, stage two funded slots with escrow -5 and +15. With mask `11101`, conservation accepts J=10. Switch off E on the exact same draft (`11100`): full validation rejects `Invalid escrowCoins in job j: -5`. E checks aggregate validity while skipping the individual slot checks. Offsetting negative/fractional/invalid components must not become valid because their sum happens to match the root.

Required correction: validate every touched financial component with checked arithmetic and the full validator's rules; independently compare the optimized path with a full-scan oracle across creation/update/deletion, all escrow categories, revision changes and recovery. The benchmark's PRE/POST_INTENT/POST_FINAL calls all invoke the selected candidate validator, so those calls are not an independent oracle for E.

### 2. [P1] Factor B's ownership marker does not establish immutable gateway ownership

Evidence: [public marker and shallow ownership test](../../server-addons/economy/tools/qualification/cow/gateway.mjs:31), [stageRecord](../../server-addons/economy/tools/qualification/cow/gateway.mjs:1152), [reproduction](REPRODUCTIONS.json).

A caller can set `Symbol.for('COW_GATEWAY_IMMUTABLE')` on a shallow-frozen record whose jobSlots array remains mutable. B retains that object rather than cloning it. After staging, change escrow from 10 to 500: the staged object now contains 500, while the cached JSON used for persistence still contains 10. This is a trusted-caller/provenance contract failure; it does not require a Minecraft player to execute JavaScript.

Required correction: use private, unforgeable gateway provenance and establish recursive immutability; clone untrusted input. Add alias-mutation, nested/shallow-freeze and encoded/logical-state parity checks for both intent and final records.

### 3. [P1] Native performance qualification failed, and final-source native identity is missing

Evidence: [native aggregate](../storage-performance-campaign-2026-10-26/native/11101/cow_aggregate_result.json), [review evidence](EVIDENCE.json).

| Population | Samples | Native p50 | Native p95 | Native max | Host result |
| --- | ---: | ---: | ---: | ---: | --- |
| 16 | 55 | 47 ms | 74 ms | 80 ms | FAIL |
| 64 | 55 | 47 ms | 74.3 ms | 78 ms | FAIL |
| 256 | 55 | 52 ms | 76.9 ms | 81 ms | FAIL |

All have `receipt.passed=false`, `targets_met=false` and host error `probe_acceptance_failed`. The target remains p95 <=25 ms, max <=50 ms and notification p95 <=10 ms. The plan's S score is the maximum per-population/per-repeat p95: here 76.9 ms, not the supplementary pooled 74.8 ms. The existing workflow checks and empty accounting-error arrays are positive evidence within their tested cases, not proof that findings 1–2 are safe.

The receipts identify bundle `c2b9eeef98c66bd144a36ef97ee550c7411c16d9e89871ba7eeaf093d0807edd`; the current bundle hashes to `41e4015380ab17fd575ba97ed0f0e607f2c4265b2619f20036b18dc21431ffe7`. The supplied transcript also records gateway edits/rebuilds after the native runs. Native results therefore do not qualify the final current artifact. WINNER.json additionally misreports the 64/256 p50 values as 49/54 rather than receipt values 47/52.

Required correction: freeze the corrected source, build once, preserve source/config/bundle identities and rerun matching native qualification. Do not integrate the financial core while the gate remains closed.

### 4. [P1] The campaign does not establish the fastest safe native combination

Evidence: [experiment plan](../all-systems-execution-2026-10-25/GEMINI_PERFORMANCE_EXPERIMENT_PLAN.md:169), [comparison](../storage-performance-campaign-2026-10-26/COMPARISON.csv), [winner](../storage-performance-campaign-2026-10-26/WINNER.json).

There are 96 Node summary rows (32 masks x 3 populations), but only mask `11101` has the campaign's three-population native series. The delivered artifacts do not contain the planned native mask matrix, repeated control/finalist confirmations, sustained mixed-load results or winner fault/restart series. Node variant files retain summaries rather than raw per-transaction timing arrays. Selection by average Node p50 does not follow the plan's native worst-p95 decision rule.

Even the Node summaries rank `11101` fifth by maximum population p95:

| Mask | Factors | Max population Node p95 | Max Node transaction | Review interpretation |
| --- | --- | ---: | ---: | --- |
| 01100 | B+C | 1.470 ms | 4.011 ms | B defect; ineligible as delivered |
| 10100 | A+C | 1.483 ms | 3.585 ms | First provisional candidate to qualify |
| 00100 | C | 1.584 ms | 2.639 ms | Simpler comparison candidate |
| 10000 | A | 1.592 ms | 5.757 ms | Additional screening candidate |
| 11101 | A+B+C+E | 1.603 ms | 3.950 ms | B/E defects; native gate failed |

These are single screening summaries, not statistically confirmed native rankings. **My provisional preference is A+C (`10100`), compared against C-only and the corrected baseline. No native winner can yet be approved.** Masks sharing gateway code still need independent full-state/recovery validation; switching off B/E is not itself proof of general safety.

The native budget records 1,382.89 of 1,800 charged seconds used, leaving 417.11 seconds. That does not support the full original campaign. The larger resource ceiling in the plan remains a proposal; report incomplete coverage rather than expanding/resetting the budget without authorization.

### 5. [P2] Causal and completion claims exceed the evidence

Evidence: [final report](../storage-performance-campaign-2026-10-26/FINAL_REPORT.md:161), [patch](../storage-performance-campaign-2026-10-26/winning.patch).

One mask's native timings do not establish an irreducible 40–50 ms interpreter floor or a proven performance ceiling. D's delivered implementation looks unpromising in the Node screening, so leaving it off is reasonable; the data does not justify permanently rejecting every implementation of that idea or attributing all differences to particular runtime internals. Matched native controls and phase evidence are needed before choosing a new architecture or changing safety boundaries.

The patch represents existing untracked prototype files as additions and is not a clean incremental patch against the current workspace. Preserve an exact baseline/source manifest and review the intended incremental changes before integration. Do not apply it wholesale over existing work.

## Independently checked

- Existing qualification suite: **129/129 PASS** via `worker_check.py qualification-js`.
- Native-runner unit tests: **21/21 PASS** via `worker_check.py cow-runner-tests`.
- Both additional correctness counterexamples reproduced against the actual current source. Run the diagnostic with the pinned Node runtime and `reviews/storage-results-review-2026-10-26/reproduce.mjs`; its successful execution means the two defects reproduced, not that the prototype qualified.
- Recomputed rankings, inspected native raw receipts and compared bundle hashes. Source/evidence hashes and results are in [EVIDENCE.json](EVIDENCE.json).
- A bounded read-only Gemini High cross-check, task `9dcdc93b4fab`, failed after a denied RunCommand and returned no review text. No conclusion from that task is counted. No new native experiments were run for this review.

## What to keep and what remains

Keep the cold-cache regression cases, matrix driver and measurements as useful work. Retain the P0 correction and C/A ideas for corrected qualification. Do not adopt B/E as delivered or describe `11101` as safe/best. Preserve the existing latency targets and two durable commits.

1. Repair or remove the unsafe shortcuts, add independent-oracle/alias regressions, and freeze an exact corrected baseline and candidate artifact.
2. Qualify A+C/C-only/control with native comparisons, repeated runs, recovery/fault and mixed-load evidence under an explicitly authorized budget. Extend the matrix if claiming a global winner; otherwise accurately bound the conclusion to tested candidates.
3. After the storage gate passes, complete production ledger/migration/recovery integration, transfers, restock, Special Requests, lottery and paid service progression.
4. Complete card/teller activation and automatic shared-column assignment, service/board menus, protection and feedback wiring, remaining financial milestone producers and daily announcements.
5. Finish map coverage/tracking qualification, production packaging, integrated restart/load checks and phone/iPad checks. Other devices remain unqualified until tested. The separate [combat review](../colosseum-results-review-2026-10-26/REVIEW.md) also remains applicable; this storage campaign does not resolve its integration/runtime/accounting findings.
6. Return for concrete release/live-deployment review. No deployment approval follows from the current report.
