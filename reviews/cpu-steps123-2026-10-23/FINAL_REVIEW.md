# Independent final review resolution

Gemini High task `0e4a5e45c896`, model `gemini-3.8-flash-high`, explicit effort
`high`, returned a substantive read-only review. Provider terminal state **failed**,
`provider_status=ERROR`, process exit0, denied_actions[], no commands/checks/edits.
This is not a successful worker job or independent test execution. No quota/auth
failure was reported; no retry or account change. Actual response/usage is retained
in GEMINI_FINAL_REVIEW.json. Codex independently inspected all four concerns.

1. **Claim: new roots remain config-v2 and bypass/reject accelerators. Rejected.**
   The supplied diff elided unchanged code. `automation.configure()` immediately
   updates the value to `catalog-automation-config-v3` when a registry is supplied,
   before publishing/validating. The new-root/restart tests explicitly exercise
   this, and all12 paired full production records ran real child and parent fast
   dispatch with independently verified V3 configurations. Do not relax validation.
2. **Claim: warm masks leak other anchor modes. Rejected.**
   `_unpack_query_rows(..., mode=mode)` filters warm cached rows before returning
   them. Moreover masks contain only selected-mode layout IDs and the projection
   verifier rejects duplicate IDs. The final scorer independently gates modes.
   Added all-mode cache cold/warm and concurrent response-isolation checks; all
   serving trial streams and full ordered outputs also match the oracle.
3. **Claim: registry-independent cache keys permit registry collisions. Rejected
   for the production call path.** Keys hash the full world entry, including
   `registry_revision`. `AutomationStore._manifest()` requires every V3 entry's
   revision to equal the supplied manifest registry's digest. The verified
   snapshot context is immutable, rehashed and independently decoded per request.
   `_projection()` additionally verifies the payload registry against the entry.
   Client requests cannot supply a registry. Two different registries therefore
   cannot share the same validated entry/key. Passing fabricated mismatched
   arguments directly to private helpers is not a reachable API query.
4. **Claim: border_side<2 divides by zero. Rejected.** `rank_v3()` first calls
   `validate_request_v3()`, which restricts sides to2048/4096/8192. Added oracle
   parity over all three sides and all four accepted anchor modes, including
   Nether and inside-border scopes. Do not clip the denominator or weaken the
   validator to support invalid sides.

Codex additionally hardened malformed internal compressed-mask headers to raise
an explicit ValueError; a regression covers this. Valid inputs and timings are
unchanged. Tests retain corruption checks, strict thresholds and exact ranking.
The complete paired performance/semantic results supersede the packet's first
pair example. No material defect was established by the four reviewer claims;
final adoption still depends on affected tests and detached rollback qualification.

## Subsequent detached startup finding (Codex)

Live root preflight exposed a pre-existing problem outside the performance packet:
query-worker startup unconditionally opened SegmentedCatalog, whose existing strict
guard rejects a colocated legacy `catalog.sqlite`. The frozen old reader also
failed; the original running service was untouched. No database was deleted,
renamed, replaced or migrated. Query-worker startup now selects AutomationStore
when an automation snapshot exists, as service.query already does, and fully
verifies the current snapshot before readiness (including zero-cache setups).
Otherwise it retains the strict legacy reader and guard.

The new regression failed before the fix for both1and2 workers (EOFError), then
42 startup/worker/public-boundary/bootstrap tests passed19.43s. It checks unchanged
legacy bytes, exact automation results, valid cursors, retained strict legacy root
rejection and corrupt-current startup failure. The rollback source has the same
minimal startup repair but retains the frozen old scoring/cache implementation;
ROLLBACK_SOURCE.json records its sole source difference. This prerequisite does
not alter request processing or the paired serving measurements. Detached
successor/rollback qualification is rerunning under the existing step3 cap.
