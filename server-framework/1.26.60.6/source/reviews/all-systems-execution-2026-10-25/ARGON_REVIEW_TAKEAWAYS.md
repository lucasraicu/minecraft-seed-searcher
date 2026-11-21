# Argon performance review — Codex resolutions (2026-10-26)

The review identifies useful work. Current native16 benchmark remains p95 74.6ms/max82ms,55samples,zero reported accounting errors;25ms/50ms targets not met. No production feature changes made during this review.

## Confirmed and adopted as next priorities
1. Correctness FIRST: chunked startup puts segmented descriptors in the logical cache; direct invariant scans can skip underlying job liabilities. Independently reproduced in memory: a segmented job holds10coins, the root falsely declares J=0, and cold assertConservation accepts; after getRecord hydrates the same job, the same check rejects actual10 vsroot0. Therefore previous benchmark accounting passes do not prove this case safe. Hydrate verified logical records or resolve every relevant descriptor before scanning. Add a cold/warm consistency regression for segmented accounts, jobs and lottery liabilities.
2. Reuse unchanged segment encodings and exact byte metadata, preserving descriptor identity, total segment count and storage readback. Current prefix checksum cache saves hashing work but splitting/encoding/scanning still repeats on unchanged chunks.
3. Cache boot pages only after successful readback; preserve store-scoped identity and corruption checks. Reuse canonical encoded leaf entries and exact byte counts when safe.
4. Correct instrumentation: final-commit span includes final drafting whereas intent-commit span starts after intent drafting; copy_clone_ms duplicates totalDraftMs rather than separately measuring cloning; txExplainedMs overlaps contained spans and omits the mid-transaction full audit. Use nonoverlapping measured spans, keep the same approved end-to-end gate.
5. Incremental verified financial aggregates are a candidate after correctness fixes: immutable ownership, revision invalidation, exact safe-integer deltas, all mutation/recovery paths, independent full reconciliation and corruption/fault tests are mandatory. O(dirty) itself is not a safety violation; an unverified cache is.

## Corrections to Argon
- The manifest record is explicitly warmed before the measured loop, so cold record reassembly does not explain its repeated76ms median. Cold tree page loading is a separate confirmed possibility.
- Reported utf8/clone/freezing cost estimates were not separately measured. Checksum diagnostic strings are cut by UTF16 length, so labels are not exact UTF8 KiB. Do not derive exact per-byte costs or predicted p95 from these measurements.
- 2400*2+120 is4920, not below4096. JSON escape expansion, control characters, Unicode, surrogate handling, record-key escaping and actual wrapper metadata must be accounted exactly. Preserve final byte guards. A concrete2400-backslash chunk serializes to4904bytes with the current wrapper shape.
- Do not call deepFreeze directly on arbitrary caller objects. It changes caller ownership; Object.isFrozen is shallow, and current deepFreeze returns immediately for an already-frozen parent with mutable descendants. Sharing is safe only for objects known to be deeply immutable under gateway ownership; clone untrusted input.
- Manual JSON assembly must preserve complete canonical escaping/order/schema and exact ceilings; cached raw fields must not become authoritative user-controlled metadata.
- Moving the audit outside the timer would change the approved benchmark. Optimize and measure required work; do not manufacture a pass by excluding it.
- Predictions of28–33ms or<0.1ms remain hypotheses. No post-change native run supports them, and28–33ms itself is above25ms.

## Independent reviewer resolution
Gemini High read-only task5f98ba7c8ad1 succeeded without actual denied actions. Its suggestion to relocate the mid-span audit outside measurement is rejected. Its description of descriptor hydration as merely hypothetical is superseded by the concrete cold-cache reproduction above. No implementation was dispatched for this review; existing approved implementation scope remains, with the financial gate closed.
