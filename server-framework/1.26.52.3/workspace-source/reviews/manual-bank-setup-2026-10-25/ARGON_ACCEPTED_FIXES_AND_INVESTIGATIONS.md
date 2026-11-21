# Accepted Argon fixes and investigations

This addendum is part of COMBINED_IMPLEMENTATION_PLAN.md. The user authorized adding the four fixes and three guarded investigations below to the plan. Status: planned, not implemented or measured. All eight confirmed product choices remain authoritative. Feature implementation and live-server work remain on standby pending approval of the combined design.

## Work and dependency map

| ID | Work | Owner and stage | Completion evidence |
|---|---|---|---|
| AF1 | Advancement-book overlay survives packaging | C, Wave 3 compatibility builder; E verifies final deliverable | Direct/nested archive tests and final packaged item bytes |
| AF2 | Active listing limit follows configuration | D, Wave 4 UI; A verifies final core admission | Listings 11–20, terminal-ID and stale-form regressions |
| AF3 | Setup guide matches selected deployment | D, Wave 4; E verifies release evidence | Guide/manifest/version reconciliation |
| AF4 | Consistent stopped-server paired backups | D, guide and procedure; E verifies disposable restore | Stop/backup/hash/restore/failure-path evidence |
| AI5 | Bank-state and storage-validation cost | B and C, Stage 0 baseline then owning-wave experiments | Comparable profiles plus unchanged safety checks |
| AI6 | Duplicate portable-item scans | D, Stage 0 investigation; C owns any later grave vendor changes | Coverage/failure tests, scan counts and measured benefit |
| AI7 | Preserve fast boundary protection | C, every candidate and final qualification | One-tick scheduling retained; protection regressions pass |

Shared-file edits always return to the existing owner. Expand any new helper, test or generated-output path into the worker's explicit grants before dispatch. These tasks do not authorize a worker to edit another owner's files or deploy to the existing world.

## AF1 — Advancement-book packaging fix

Confirmed source defect: `server-addons/compatibility/build.py` admits the authored `items/advancements_book.json` in input validation, but both direct and nested archive output paths insert only `scripts/` overlay files. The earlier readiness deployment explicitly staged the book item by hand; it did not repair this builder.

Change output insertion/replacement to include only the already-authorized non-script book item, using the correct BP prefix in direct, folder-prefixed and nested `.mcpack` layouts. Do not broaden the overlay whitelist or copy arbitrary vendor files. Preserve original archives, manifest identity, unrelated archive entries, deterministic output and recorded patch provenance.

Extend existing `test_book_overlay.py`, `test_builder_regressions.py` and/or `test_build.py` fixtures. Inspect the finished `.mcaddon` and nested `.mcpack` contents, not just accepted input or an intermediate file map. Assert the output contains the authored book item at the proper path, its JSON enables `minecraft:interact_button`, and preexisting item content is replaced correctly. Assert unrelated entries remain byte-identical, no duplicate target entry exists, and forbidden non-script overlays still fail. Match the installed candidate to the verified packaged artifact in disposable touch-client qualification; no manual file copy counts as builder acceptance.

## AF2 — Configured ACTIVE listing limit

Confirmed defect: `src/gameplay/stall_ui.ts` uses `stall.lotIds.length >= 10` in the create-listing form, while the owner menu and core admission use a configured limit currently equal to20. Raw `lotIds` can include terminal records and is not the ACTIVE count.

Use the engine's authoritative current stall/lots to count ACTIVE listings and compare against `getConfig().maxLotsPerStall`; use that same limit in notices and displays. Re-resolve state, revisions, identity and access after asynchronous forms. Keep the engine's final locked admission check authoritative. UI validation never grants a reservation or bypasses capacity/recovery checks.

Acceptance in existing gameplay/core runners: listings11 through20 are admitted when eligible; the21st is refused before item removal; SOLD/DELISTED/FORECLOSED IDs do not consume ACTIVE capacity; non-default limits work; another successful listing while the form is open causes a clean stale/cap refusal with no extra native effect. Keep this coordinated with the already-planned reference-safe terminal-index retirement.

## AF3 — Deployment guide reconciliation

Owner D additionally owns root `SERVER_SETUP_GUIDE.md`. Reconcile pack tables, installation commands, directory layout, API/experiment notes and launch checklist against the selected manifests and latest verified deployment receipt. Include economy BP/RP and its embedded eight-milestone companion, including Open for Business. Remove directions that would additionally install the legacy standalone signature-seven companion in this deployment. An older API number alone is not proof of incompatibility.

Use the selected dedicated VCMC Server variant and its authenticated relay/linking procedure. Do not replace it with the separate VCMC World overlay. Preserve each pack's qualified API pins and distinguish original download metadata from patched deployed output. Record actual pack UUID/version/hash evidence rather than assuming a pack count. Align player-capacity prose with the chosen configuration, and distinguish client view capability from demonstrated device/server performance.

Acceptance: every active pack in the deployment manifest is represented accurately; legacy alternatives are clearly labeled; the eighth milestone is documented; installation instructions preserve the dedicated VCMC variant. Current guide claims such as universal 20-player stability or an exact pre-generation duration are not acceptance evidence. No new server tuning is authorized here.

## AF4 — Replace unsafe backup examples

Replace the guide's live `tar` examples with the stopped-server paired-backup procedure already required for migration. Gracefully stop the intended BDS process/container, confirm termination, then copy the entire world plus exact BP/RP files, world pack lists, configuration and relevant identity/permission files. Keep the backup together with hashes, source/release identifiers and an explicit restore procedure, outside active generation pruning. Ordinary backups use this consistency rule as well as the first-v3 migration backup.

Check command success and archive integrity/content, not merely archive-file existence. Do not prune the last known-good backup before validating its replacement. Test interrupted/failed stop, incomplete copy, low space, corrupt archive and failed hash verification without reporting success or deleting good restore points. Restore a disposable paired world/pack backup and verify ledger/native custody, account identities and pack versions before certifying the procedure. Server restart behavior is explicit; no stop/restart of the current live server is authorized by this documentation task.

A live `save hold/query/resume` workflow is not substituted casually: its exact readiness, copy-length and failure/resume behavior must first be qualified on the pinned BDS. It is a future alternative, not an excuse to retain raw live-world archiving.

## AI5 — Bank state and storage-validation investigation

Profile current `getState()`, `canMutate()`, `storageReady()`, registry parsing/validation and `pairContainer()` before changing them. Record real per-tick/per-action call counts, block/property reads, time distributions and burst behavior at the same declared account/player/storage load as the Stage0 persistence benchmark. Do not infer measured cost from the approximate block-count estimates in Argon's review.

Candidate: cache validated state/registry data by bank ID and active-layout revision or unchanged authoritative serialized value. Invalidate on every relevant mutation, reload and detected property change, not only `register()`/`commission()`. Malformed or mismatched new state fails closed rather than reusing a healthy stale cache.

Candidate: retain full commissioning and bounded reconciliation validation, with fresh verification of every actual source/destination storage unit touched by a transaction. Stall operations may target their three pairs, jobs their owner's separate pair. Verify layout/owner identity, native joining, support/clearance and slot contents at mutation; a cached health flag is not custody proof. Never replace all safety checks with a 30-second sweep. A change to the bank's global failure domain needs an explicit correctness review before adoption.

Acceptance: comparable before/after timings and read counts, plus tests for changed layout revision, stale UI, unload/reload, corrupt registry, removed/rotated/unjoined chest, new adjacent chest, ownership mismatch and maintenance. Improve measured work without accepting stale or uncertain stock; retain existing conservation and recovery guarantees. If benefit is not established, keep the current behavior and record the result.

## AI6 — Portable-item ownership and scan investigation

Both `portable_items.ts` and the grave vendor script currently scan for the three access items; the grave script also has a20-tick scan alongside its grave-card HUD work. Investigate one authoritative locking/issuance service and coalesced inventory-change processing, with measured scan/write counts. Preserve the grave HUD/navigation timer and grave-specific owner/lore behavior.

Do not delete periodic recovery merely because spawn/inventory events exist. Preserve inventory and offhand coverage, startup/hot reload, death/respawn, disconnects, full-inventory empty-slot retries, temporarily unavailable item definitions, per-type failure isolation, deduplication and protection of existing copies. No dropping or overwriting stock; no repeated writes/events when flags are already correct. Keep or qualify a bounded fallback until event/offhand/failure coverage is demonstrated. If a cross-addon handoff is needed, ensure grave behavior remains safe when economy is absent or not ready.

Owner D retains `src/gameplay/portable_items.ts` and its tests; any justified grave patch returns to C with explicit `server-addons/compatibility/vendor/grave/scripts/grave.js`, vendor/compatibility test and provenance grants. Profile first; centralization is not an assumed performance result or permission to remove recovery paths.

## AI7 — Keep the one-tick boundary guard

Retain `system.runInterval(...,1)` as the scheduling target during these investigations. Optimize parsing, cache use and unnecessary lookups before considering frequency. Do not adopt a four-tick interval or claim200ms is imperceptible. The existing truthful caveat remains: scheduling under lag is not a wall-clock guarantee or universal pre-teleport prevention.

Run the existing staff/upstairs/entry/exit, pre-opened-form, pearl/chorus/wind/rocket/Riptide, outside-projectile/portal, login/respawn and safe-destination regressions with candidate optimizations. Immediate interaction authorization remains required. A slower guard would require separate evidence and explicit review of the protection change; it is not part of this addendum.

## Scope and verification status

Keep manual stall setup, native job double chests, pending earnings collected at tellers, existing fencing until evidence-backed reconciliation, and nested-container exclusions. Argon's automatic placement, barrel substitution, remote earnings collection, relaxed fences and empty-container suggestions are not added. Product choices are unchanged.

This document adds future work and acceptance requirements only. It does not claim the two runtime defects are fixed, the guide updated, backup restoration tested, performance improved, or client behavior qualified. Antigravity implements within the existing approved-once-design-gate workflow; Codex independently reviews/integrates. Documentation checks are not feature acceptance.
