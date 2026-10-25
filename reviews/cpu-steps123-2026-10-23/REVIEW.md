# Plan critique reconciliation

Gemini High worker8861616f1ca9, modelgemini-3.8-flash-high, explicit effort high:
terminal succeeded, process exit0, denied_actions[], no edits/tools/checks.
This is a tool-free critique of the supplied plan and source evidence, not test
execution. Full response and usage: GEMINI_CRITIQUE.json. Codex inspected the
source and resolved each consequential point below.

Accepted refinements:

- Make the matrix explicit: two existing worlds, three pairs/world, two arms
  (12 complete records) for each baseline/candidate comparison. Eight saved worlds
  in step2 are component correctness coverage, not48 full extraction runs. The
  review's48-run reading was not the intended matrix. A charged pilot/trace and
  cost projection must establish feasibility before consuming the allocation.
  Trace acquisition and preparation remain charged; budgets are not reset or
  gamed by excluding necessary work. Timing on an idle host is required.
- Name every configuration update: strict options whitelist, pin validation,
  configure/policy construction, extraction-child propagation and dispatch. Frozen
  source modules and old pin meanings remain unchanged. Source fingerprints must
  cover transitive numerical helpers/config/calibration dependencies.
- Specify the extension fix structurally: valid extension schema is Overworld-only.
  Remove the impossible Nether lookup after strict validation, and test corrupt
  dimensions as errors. Tests must include actual production bundles/extensions.
- Explicitly retain the32MiB read-view/32MiB result cache split; stream bounded
  world/side blocks, account for retained buffers, and measure complete requests.
- Qualify a detached successor service on a temporary loopback port before touching
  the catalog service; preserve and test the rollback capsule and historical shares.

Rejected or qualified reviewer claims:

- The draft already forbade edits to frozen sources, specified validated dispatch,
  required the real-extension regression and forbade float ranking. These are valid
  risks to test, not proof that the proposed plan ignores them.
- 193MB is the full three-scope corpus, not the per-request allocation. Exceeding a
  cache allowance is not automatically an OOM at4GiB; the current codec loads bounded
  world/side blocks. Cache thrash must be measured, not inferred from total disk size.
- Do not use permissive `.get(..., 'nether')` to accommodate malformed extensions.
  Current strict schema has no Nether extension dimension. Preserve original
  semantics and reject corruption.
- Do not use a writable file-backed mmap whose post-verification mutation can alter
  exposed rows. Verified immutable owned bytes remain the safe baseline. No hidden
  RSS/cache accounting exemptions for NumPy/mmap.
- Computing Decimal scores only after selecting top-K is unsound without an exact
  proven ordering bound. Preserve Decimal50/isqrt for every candidate requiring
  comparison, or publish exact precomputed values bound to the source. Materialize
  display payloads late; do not defer ranking arithmetic incorrectly.
- Do not replace per-request artifact rehashes with a startup-only hash. Existing
  guarded-read tests require warm source corruption detection, including nonmatches.
- GC must traverse/validate new dependencies, never simply ignore typed envelopes.
- Choosing summary-first as a fallback for Realm parity failure is conditional:
  integrate only individually qualified candidates, explicitly reporting no-go for
  the other; do not claim both delivered if a required gate fails.

Remaining uncertainties are explicit: full-production finite-work tracing may
require additional benchmark adapters; direct-block scoring may not achieve the
30% latency target within existing limits; offline derived lifecycle may be needed
and must pass recovery/identity tests. No numerical speedup is promised by approval.
If a cap prevents required verification, preserve evidence and report the exact
unfinished gate. Step4 remains excluded.
