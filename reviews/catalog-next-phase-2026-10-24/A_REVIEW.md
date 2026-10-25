# Stage A direct source audit

The optional Gemini source review9b4b7c0f2e29 failed: explicit High verified,
RunCommand denied, empty response, permission_denied. It is not a valid review.
No retry/bypass; raw failure retained. Approved plan critique remains valid.

Codex inspected data-before-pointer fsync order, atomic predecessor retention,
fail-closed poisoned writer, same-path stale-writer guard, explicit source binding,
base/delta hashes/sequence/frontiers, reset hints, partial-world export and complete
referenced-set generation handoff. Found and corrected:
- New checkpoint/objects directory hierarchy now fsyncs each new directory and
  its parent before any acknowledged root can reference it.
- Disk read/clone and writer initialization now use shared checkpoint lock to
  avoid racing committed-root read against compaction GC; commit/GC use exclusive.
- Clone rejects an existing target rather than overwriting a committed root.
- Boolean base/delta sequences rejected explicitly, not accepted via int equality.

All changes above precede the12-record qualification matrix. Main application
producer assumptions are explicit: only appends to biomes outside announced
extractor lattice resets. Full exact acknowledgement/output oracles independently
verify those assumptions. No recursive identity-based dirty inference is used.
Crash tests kill real processes before/after each of8file/directory fsync barriers
for a delta commit, then reopen/read/advance a valid old/new generation. Injected
prewrite and post-promotion GC failures, stale writers, corruption/truncation,
compaction, clone, reset and source binding have separate assertions. No checks
are weakened; all failed attempts remain charged. No production integration yet.
