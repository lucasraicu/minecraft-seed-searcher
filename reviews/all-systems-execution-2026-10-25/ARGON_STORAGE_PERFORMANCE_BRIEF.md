# Argon review request: Bedrock persistence performance blocker

Read the included source and native evidence. This is a read-only investigation: identify the highest-impact safe corrections, with file/line evidence and concrete verification. Do not edit, deploy, change account permissions, or execute server/world commands.

## What is blocked
The user approved a changed-record/page copy-on-write persistence prototype before implementing the new production financial ledger. Production economy core is still schema2. The prototype must preserve transaction correctness and achieve native synchronous transaction p95 <=25ms, max <=50ms, notification p95 <=10ms, zero watchdog timeouts. Financial implementation is gated on that result. These are the approved engineering targets; do not silently weaken them.

## Latest actual evidence
- Pinned BDS image: bedrock-verification-poc:1.26.52.3. Script SDK: @minecraft/server 2.11.0-beta.1.26.50-stable.
- Latest reviewed candidate, series split-prefix-root-20261025-d, population16:55 samples,11 workflows x5 repetitions. Zero reported accounting/readback errors; NO performance pass.
- Total synchronous span: median34ms, p95 74.6ms, max82ms, min27ms.
- return_162_manifest: median76ms, max82ms. Deposit median29ms; withdrawal28ms; transfer30ms; purchase38ms; jobdelivery40ms; prizeclaim42ms; tickets44ms.
- Measured median phase fields: serialize/hash21ms, pathcopy/traversal1ms, invariantvalidation4ms. Clock is Date.now in BDS, quantized; zero medians do not prove zero cost. Phase fields are not necessarily exclusive, and sums of medians cannot explain p95. Audit the instrumentation as well as the implementation. In particular, txExplainedMs currently combines draft/commit/journal spans that may overlap; do not treat its residual as rigorous exclusive attribution.
- Latest candidate has NOT been run at64 or256 yet. The earlier complete165-sample series failed p95126.9/124.3/135ms across16/64/256, with zero accounting errors. That is historical evidence, not a result for this candidate.
- Node qualification currently126 tests pass independently. Native correctness evidence remains limited to tested workflows, not release certification.

## What has already been changed
Child pages are written and read back before a small econ_meta root pointer is published LAST, for BOTH INTENT and FINAL. COW reuses unchanged tree branches. Large records are segmented, and identical segment payloads can reuse verified existing keys. Root identity is rehydrated from verified metadata on restart so GC preserves current/previous roots. Generic draft rollback preserves the published INTENT; it does not automatically rewind metadata.

Exact-parity checksum loop optimization improved native16 p95 from109.3 to89.6ms. Prefix checkpoints and immutable single-pass root encoding reduced it to74.6ms. The reported98.22% work reduction is ONLY the number of UTF16 code units hashed for repeated large return-record updates (1,395 processed,76,800 reused across5samples). It is NOT a98% total transaction latency reduction. Checksum output remains identical to the reference algorithm.

## Source paths to inspect first
- tools/qualification/cow/gateway.mjs: stageRecord, commitIntent, commitFinal, invariant checking, cache promotion.
- tools/qualification/cow/segmentation.mjs: raw record serialization, chunk splitting, exact byte measurement, prefix checksum cache and segment reuse.
- tools/qualification/cow/tree.mjs: packNode, leaf packing, path copying and entry byte caches.
- tools/qualification/cow/publication.mjs: createEncodedRoot, opaque descriptor validation, child/root/meta publication and recovery.
- tools/qualification/persistence_envelope.mjs: exact checksum and UTF8 routines; schema/capacity fixture.
- tools/qualification/cow/workflows.mjs and staging.mjs: representative mutation workload and full fixture, especially162-item return manifest.
- tools/bedrock/cow_persistence_probe.js: measured span boundaries and native diagnostic.
All tools paths above are under server-addons/economy/.

## Constraints
Preserve C+J+L+B=10R, safe integer/headroom checks, exact item custody, locked ownership, persisted intent/final evidence, readbacks, restart fencing, corruption detection, current/previous/audit/in-flight GC pins and no yield between irreversible business effects and final commit. No shrinking the fixture or skipping workflows. Engineering envelope includes256 accounts,20 detailed1024-byte receipts/account,20 stalls/3240 market slots,20 job chests/1080 slots,1000 lifecycle records plus1000 ops and1000 recoveries,1280 ticket entries,128 protected claims,50 round history records. Current page target4KiB, hard16KiB, strict property limit<30000 bytes, fanout16/depth4. Any sizing proposal must prove the full envelope still fits.

Do not conflate world dynamic-property readback with disk fsync or exactly-once client delivery. Production money paths and live worlds must stay untouched during investigation. Native harness has hard120sec/run, a shared1800sec budget and a global exclusive lock. About1153.39sec has already been consumed; run no native experiments without coordinator scheduling. Split fixtures retain55 samples each and require a matching-series/bundle/config aggregate before a full pass.

## Requested answer (concise)
1. Explain the remaining bottleneck using source evidence; distinguish measured facts from hypotheses.
2. Give the top3 concrete safe fixes, ordered by likely impact. Identify the smallest files/functions changed and any format/recovery implications.
3. Assess why a metadata-only return-manifest update still costs~76ms despite prefix hash reuse. Check repeated chunk encoding/UTF8 scanning, old-segment verification and leaf/root repacking.
4. Identify any correctness defect introduced by caching/opaque roots/GC or by the benchmark itself. Do not recommend deleting safeguards to make the timing pass.
5. Give precise tests and native comparisons needed for each fix. Do not promise a predicted PASS from Node timings. If25ms cannot be reached under the approved design, explain the evidence and the smallest architectural tradeoff for user review.
