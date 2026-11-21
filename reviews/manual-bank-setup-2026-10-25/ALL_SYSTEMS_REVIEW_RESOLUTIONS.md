# All-systems plan review and integration — 2026-10-25

## Authority and current status

User confirmed the complete bank/economy plan, milestones 9–16 and prerequisites, realm map and gazebo lottery. User explicitly redirects future half-sales-tax/full-withdrawal-fee funding to the lottery. Historical burns stay burned. Small/big tuning was requested as a proposal for review. Phone/iPad are available now; device availability is not a newly passed client test.

The primary combined plan, required ALL_SYSTEMS_RELEASE_PLAN.md and BANK_ECONOMY_ACCEPTANCE_CASES.md form the concrete reviewable plan. The new allocation supersedes older burn-only wording in historical scope decisions, feature specifications and review resolutions; the eight original product answers remain intact. No source feature, asset, live world or server configuration was changed. Significant implementation and proposed tuning still require final user approval. Native qualifications are execution gates, not already passed checks.

## Worker evidence

- Document coding worker `421162898305`: terminal SUCCEEDED, process 0, provider SUCCESS, Gemini `gemini-3.8-flash-high`, High reasoning. Actual writes to four owned Markdown files, denied actions empty, Python setup and structural acceptance passed. Full receipt retained as ALL_SYSTEMS_DOCUMENT_WORKER_RESULT.json. Codex integrated selected authored sections rather than accepting the broad main-plan shortening wholesale.
- Initial read-only critic `30301eb8790e`: terminal FAILED, unapproved RunCommand, no accepted findings. This was a scoped command-permission mismatch, not a quota failure. Retained ALL_SYSTEMS_REVIEW_PERMISSION_FAILURE.json.
- Scoped read-only retry `bc251679c959`: terminal SUCCEEDED, process 0, provider SUCCESS, same model/High; explicit bounded inspection wrapper passed, no edits or denied actions. Full receipt retained as ALL_SYSTEMS_GEMINI_CRITIQUE.json. No unbounded permission changes, account switching, feature-worker dispatch or bridge changes.

## Independent critique dispositions

1. **Lottery subledgers and cap overflow — accepted, already intended; made explicit.** L includes available funding, reserved closing prize and unpaid claims exactly once. A claim does not disappear when a recipient is capped. Automatic credit and paid marker commit together; claims cannot fund another round. Ranking remains available + pending + own funded job holds, with unpaid lottery claims shown separately.
2. **Countdown restart — accepted.** Persist an absolute closing deadline, enforce it on every confirmation, resume remaining time or settle after expiry without reopening purchases. Reservation and state transition share round locks. Add boundary/replay/clock/state tests. Never reroll a committed winner.
3. **Map-grid risk — accepted as qualification, not an invented fixed offset.** Measure native origins and footprints before promising 64 tiles cover the border. No silent border relocation or 81-map redesign. Reject the critic's Java-style `map_*.dat` reference for Bedrock: qualify the actual saved world map data and cross-world behavior without assuming that file format. No exact zero-based map boundary formula is asserted.
4. **Milestone producers — accepted with per-feature sequencing.** Real jobs, restock and vendor hooks are needed. Existing eligible milestone work may proceed independently once interfaces freeze; not every milestone must wait for every unrelated system. Preserve ACK-driven retry and migration of the existing eight confirmations.
5. **Integer split bit — accepted.** Per-seller modulo-20 tax carry plus one global persisted split bit conserves every integer coin, including odd and zero-tax sales. Preserve legacy withdrawal and market-tax burn fields; do not double-count historical tax burns.
6. **Slow funding — accepted as a risk, not a measured duration.** Two paid accounts can buy at most 50 coins in tickets; fee income or more buyers may be needed. A big round can wait a long time. The 80/20 selection is probabilistic, not exactly one big round per five. Two distinct accounts need not be online and do not prove two distinct humans.
7. **Approval and device labels — corrected.** A single migration is an engineering requirement, not a newly answered user product choice. The reviewer called touch an already tested environment; the current answer establishes device availability only. Actual new-release client tests remain pending.

## Coordinator corrections beyond the critique

- Corrected Market Maker from an erroneous 500-sale count to **500 gross coins in verified delivered sales**, and Special Delivery from an erroneous special-item-only condition to **any eligible ordinary or verifiable special request**.
- Preserved Reliable Courier at five distinct completed requests from any posters, including the same poster, and successful keyed/nonempty own-grave release rather than all item pickups.
- Clarified proposed lottery winnings are automatic **available** credit, not new teller collection; persisted unpaid claims remain protected until credit is possible.
- Added exact paid-entry confirmation/idempotency, closing cutoff, frozen draw evidence, one-time next-round creation, entry retirement after each draw, bounded claim/history admission, typed recovery and truthful BDS save limits.
- Retained all prior main-plan custody/reconciliation, adminTake/spendable-versus-ranked helpers, canonical matching, frozen mappings, setup, geometry, protection and ownership constraints. Moved the complete original detailed acceptance cases and automated/disposable QA list to a required linked appendix, updating only the monetary expectations affected by the approved funding change. This preserves the existing 60,000-byte main-document bound without deleting safety requirements.
- Preserved the complete earlier map/lottery player-flow and historical asset notes; added current supersession instead of erasing their contents. Corrected stale map-grid, ticket carryover and estimated-wait wording. The runtime sandstone asset remains a planned fix, not a completed change.
- Kept A's full persistence and lottery ownership, B's job-engine/native-storage ownership, C's vendor hooks, D's gameplay/milestone forms, E's structures/survey/package responsibilities. Actual dispatches must expand exact paths, generated outputs and prepared dependency command wrappers before execution.

## Verification limits

Document structural/link/source-preservation and arithmetic-model checks are recorded separately in ALL_SYSTEMS_PLAN_VERIFICATION.json. They do not certify a working lottery, game implementation, map survey, native API behavior, client compatibility or benchmark result. Prior verification files describe earlier document snapshots.
