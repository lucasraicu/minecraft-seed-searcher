# Focused optimization result and selected method

Completed2026-10-26. **Select A+C (`10100`) with `focused_optimization=true` as the current best tested prototype. The latency gate still fails; no production financial integration or release is approved by this result.**

User approved one focused round, then restricted additional rounds to a specific measured bottleneck and a meaningful expected gain. Direct Codex implemented this round; user directed subsequent implementation back to Antigravity with Codex orchestrator/final reviewer. Old Gemini quota failures are preserved; user manually selected an account with available usage, and the bridge is now unpaused. Codex did not switch accounts.

## Actual changes

- Avoid maintaining E's unused aggregate cache when E is disabled. Full authoritative conservation scanning remains enabled; cached aggregates are nulled so a later E-on switch cannot trust stale values. This does not fix or qualify E; E/B remain excluded.
- Reuse a private allocator-scoped segment's existing exact-content checksum instead of hashing identical encoded segment bytes again. Storage segment reuse still requires actual raw readback equality.
- Reuse chunk boundaries only when the old chunk offset and complete2400-character splitter lookahead are identical; final/changed windows fall back to the original splitter. Unicode, escaping, shifted offsets, segment-count changes and cache resets retain exact encoded results.
- Use exact ASCII detection to return `str.length` for UTF8 byte counting; nonASCII and surrogate strings use the original implementation. No schema, checksum algorithm, transaction boundaries, readbacks or recovery outcomes changed.

Both paths are in one frozen bundle, with an explicit boolean recorded in request and native receipt. The control remains A+C with these changes disabled; the candidate enables them. Default is disabled outside an explicitly selected qualification candidate. Production `src/`, live packs and worlds were untouched.

## Results

20/20 planned native runs completed: two55-transaction detailed diagnostics and18 minimally instrumented main runs (control/candidate x16/64/256accounts x3repeats). **990main +110diagnostic =1,100measured transactions**. All required safety/accounting/readback/GC/envelope and raw identity checks passed in these fixtures. Performance failures were retained as failures; there were no native retries, discarded slow samples or unsupported success claims.

| Method | Main runs | Worst per-run p95 | Slowest transaction | Worst notification p95 | Gate |
| --- | ---: | ---: | ---: | ---: | --- |
| A+C control | 9 | 91.1ms | 104ms | 0.3ms | Failed |
| **A+C + focused changes** | **9** | **53.3ms** | **56ms** | **1ms** | **Failed** |

Worst-run p95 improved41.5%, and the maximum improved46.2%, versus the contemporaneous control. Candidate p95 was lower in9/9matched population/repeat blocks, by24.3–40.1ms (median31ms). These are observed matched differences, not a confidence interval. Prior study's A+C worstp9579ms is historical context; the matched control is used for the improvement percentage because timing varies across periods/host activity.

| Population | Control worst p95 / maximum across3runs | Candidate worst p95 / maximum across3runs |
| --- | ---: | ---: |
| 16 | 77 /84ms | **47 /53ms** |
| 64 | 81.1 /94ms | **50 /54ms** |
| 256 | 91.1 /104ms | **53.3 /56ms** |

The final256-account candidate repeat itself measured47ms p95/51ms maximum, but its earlier53.3ms p95/56ms maximum remain included. “Under49ms everywhere” is not supported. Targets remain25ms p95,50msmaximum and10msnotification; all workloads/commits stay synchronous inside the established span.

Detailed64-account observations: large-return median total78→49ms, segmentation21→4ms, and the unused7ms median aggregate rebuild disappears from the candidate. Full post-INTENT conservation validation still measures8ms median. Measured checksum cost remains16ms median; JSON/native API calls remain small or quantized. Inclusive costs overlap and cannot be added as disjoint percentages. No separate ablation establishes how much each of the four changes contributes; the package is qualified together.

## Verification and artifacts

-157JavaScript qualification tests PASS, including byte/page/key/checksum parity, Unicode/offset/count/reset cases, cold recovery, full-validator negative-escrow rejection, E-toggle fallback and actual shipped focused-probe55-workflow execution.
-10direct native-study runner tests PASS. Existing26runner/13support checks were retained from the prior validated harness; this round did not rerun unrelated broad feature tests.
-Frozen exact source snapshot and hashes, bundle, requests, raw host receipts, BDS logs, source snapshots, per-transaction CSV, diagnostics, paired comparison and final verification are under [evidence-focused-v1](evidence-focused-v1/manifest.json). [SUMMARY.json](evidence-focused-v1/SUMMARY.json), [COMPARISON.csv](evidence-focused-v1/COMPARISON.csv), [FINAL_VERIFICATION.json](evidence-focused-v1/FINAL_VERIFICATION.json).
-This round charged1,157.76seconds: cumulative native usage **4,357.79 /6,000seconds**, leaving1,642.21seconds. Original history was preserved, not reset;120s/run and260s dispatch reservation/global lock remain enforced. No remaining budget is automatically spent.

Limitations from the previous study still apply: Date.now1ms non-monotonic fallback, no captured CPU-profile file despite actual command attempts, no fsync/crash-durability proof from API readback, concurrent live server/other local work, no client/network/concurrency certification. Sources/bundles and deterministic state parity are preserved; this is not a proof that every possible fault/operation has been exhausted.

## Next eligible work

Keep this method as the chosen prototype, but preserve the production storage gate. The next reviewed implementation prerequisite is closing that gate. A specific possible next optimization is checked contribution memoization for deeply immutable records, targeting the measured8ms repeated full-scan field traversal. Its benefit is a hypothesis until validated; it must not reuse E's unchecked aggregate shortcut. Require an independent review and the applicable concrete-plan approval before changing that financial validation contract. Do not run another broad mask campaign or adjust thresholds silently.

User-authorized remaining feature implementation is recorded in [REMAINING_IMPLEMENTATION_QUEUE.md](REMAINING_IMPLEMENTATION_QUEUE.md). Delegate actual eligible implementation to scoped Gemini High workers with Codex integration/final acceptance. Gates and source/API dependencies determine order; this report does not authorize bypassing them or deploying to the live world.
