# Framework archive and Bedrock1.26.60.6 migration plan

## Objective and user decisions

Preserve the current framework and upgrade its implemented economy, powers, bank, claims, civic structures, arena, storage, lotteries, requests, milestones, graves, maps and integrations for the user's26.60iPad client. Preserve teams, shelf and other design work as plans. The user requested **32auction pearls**, delivered in two legal16-itemstacks; the forward build must not retain the16-total lot. Switch the Creative/always-day test endpoint after required checks pass. Preserve the old engine/world separately.

Current state: active `minecraft-civic-creative-test-20261028`, BDS1.26.52.3, economy1.0.7,19packs. The version-mismatch error is confirmed; transport/HTTPSjoin/Tailscale are healthy. Official stable download resolver identifies `https://www.minecraft.net/bedrockdedicatedserver/bin-linux/bedrock-server-1.26.60.6.zip`. The26.60changelog releases serverAPI2.11.0, adds2.12.0-beta and tightens entity schemas. Installed economy/claims/graves/voice still include2.11.0-beta declarations. Exact needed changes must be established from the new pinned engine/SDK rather than guessed.

## Preservation already completed

`server-framework/1.26.52.3` contains2,159workspacefiles,9originaladdonarchives and19deployedpacks/1,697files. `ARCHIVE_SHA256.json` seals3,868files. No existing source/world was moved or removed. Current source and exact deployed artifacts are separate: source already contains32pearls, while archived1.0.7artifacts contain16. The source-bound auction certificate is consequently stale. This discrepancy is recorded rather than hidden or falsely called a passing build. The old archive is frozen after capture.

## Architecture, owned paths and sequence

1. **Candidate tree:** copy the preserved workspace layout into `server-framework/1.26.60.6/source/`, retaining `server-addons`, server docs, structures, bank authoring materials and exact required evidence/lockfiles so relative build paths work. Preserve plans and their approval/status history. Identify remaining external build dependencies explicitly. Exclude seed algorithms, node_modules/caches and private runtime secrets. Existing root source is retained as legacy workspace; no bulk deletion or relocation is proposed.
2. **Engine/runtime:** download the exact official26.60.6Linux artifact, record URL/hash/version and build a separately tagged/digest-pinned Docker image under `runtime/`. Reuse the established FIFO console and CPU/memory bounds. Keep old engine images, source archive and original world untouched. Runtime binaries/caches may live outside Git with their exact download hashes recorded.
3. **Compatibility:** audit the full19pack stack against the new engine. Update only required API/manifests/SDK/source/schema bindings in the candidate tree. Use compatible stable APIs where available and the matching beta only where existing features require it. Preserve addon ownership, identifiers, pack relationships and installed selection; no silent omission of broken packs, weakened protection, invented API fallback or enabling previously unqualified gameplay. Keep stable economy/storage/replay behavior intact.
4. **Auction/source qualification:** retain32pearls in two16-stacks, with meaningful stack-limit/quantity tests. Update the qualification machinery to bind the exact new engine, source dependency closure and actual fresh capture/restore/failure receipts. Do not relabel1.26.52receipts as26.60proof, bypass stale-source build failures or disable auctions merely to obtain a green package. The fresh Creative world has no active legacy lot to migrate; older external worlds remain untouched. Any discovered existing obligations in the copied world must be checked before changing a live catalog.
5. **Build and feature matrix:** run the candidate's strict typecheck, core, gameplay, bank, runtime, compatibility and packaging checks; build/validate/package/verify archives with exact source hashes and embedded main.js parity. Write a matrix separating implemented/active features, implemented-but-gated features, plans and outstanding real-client acceptance. Qualify migrated baseline behavior, not fictional completed teams/shelves or formerly unqualified release paths.
6. **Native validation:** use a version-specific harness/image target while preserving old evidence. All finite headless runs stay disposable, under the global BDS lock and shared ledger. The bounded test categories below cover changed APIs and consequential runtime paths. Stop repeating checks after their required conditions pass; retries consume the same grant. No new seed search/experiment is authorized.
7. **Deployment:** after required automated/native gates pass, clean-stop and back up the current Creative world with independent hashes. Upgrade a separate copy into `/Users/lucasraicu/Downloads/minecraft-framework-1.26.60.6-test-20261028`; never open the only original world with the new engine. Install exact verified packs and retain Creative, forced join mode, frozen noon, clear weather, allowlist/OP permissions and current connection settings. Switch the existing private endpoint to the new container and keep the old server stopped/recoverable. The user has already selected this post-check switch; no second deployment approval is needed.
8. **Client acceptance:** confirm endpoint version26.60, healthy accounting/assets/commands/relay, settings persistence and an actual iPad join. Obtain user observations for relevant menus/protection. Record headless/client coverage separately; do not call real-client checks passed without the user's result. On a consequential failure, retain the original and candidate, diagnose the bounded defect and stop claiming readiness. Never downgrade the upgraded DB into the old engine.

## Native test scope and proposed additional allowance

All old grants are consumed. Current shared usage is5,977.23seconds; current hard ceiling6,257.79seconds includes a140-secondcleanupreserve. Proposed NEW migration grant:

- At most **12finite runs**, each with **<=45-second harness timeout**, including all retries.
- At most **600additional charged seconds** for this assignment, including startup/teardown accounting.
- Raise the existing shared hard ceiling by600seconds to **6,857.79seconds**; retain the140-secondcleanupreserve. The per-assignment600-secondlimit is also enforced, so unused historical capacity cannot become extra attempts.
- Stop after the required matrix passes; do not consume spare runs as new experiments. A budget/count limit or genuine blocker requires an honest report, not invented evidence or silent extra runs.

Bounded native categories (combine compatible cases to minimize startup cost):

| Category | Required evidence |
|---|---|
| Full selected pack/API startup |19packs load, expected APIs/events available, commands register, errors investigated |
| Bank/civic assets | Correct current bank,5tellers/3panels, grounded assets and rotated placement/profile consistency |
| Civic/claim behavior | Correlated placement clearance/registration, operator interaction-only protection, hostile/passive/damage policy |
| Backed bank/template transactions | Actual inventory/coin conservation,100-coin template delivery, full inventory/refused/ambiguous/replay behavior |
| Market/requests/restock/storage | Native container/delivery paths, capacity, protected custody and persisted retry boundaries |
| Auction capture | All24actual deliveries including32pearls, legal stack sizes, cold replay blocked and partial-write evidence |
| Paired stopped auction restore | Exact capture backup restored, all24claims retained and no duplicate native writes |
| Powers/runtime capabilities | Actual required damage/effect/fire/absorption/health/movement ports, event ordering and explicit unsupported paths |
| Arena/death/grave/checkpoint | Existing implemented lifecycle/owner protection/gear-XP persistence; keep preexisting qualification gates where full proof is absent |
| Restart/reconnect/persistence | Relevant durable roots/claims/custody survive restart; no duplicate rewards/entities |
| Selected addon interactions | Grave/milestone/voice/Stalker and other migrated pack startup/capabilities; client-only evidence separately recorded |
| Final combined restore/startup | Copied Creative world retains settings/progress, paired artifact hashes, ready rollback and healthy full stack |

This is a validation allowance, not a claim that every legacy release gap can be certified in12runs. If a required migrated feature still fails, the upgrade is not ready for promotion. Preserve documented gated/planned status rather than enabling it to bypass proof. Actual client rendering/audio/multiplayer observations remain explicit acceptance items.

## Direct independent critique and resolved risks

Codex performs the critique directly under the inherited direct-work instruction/Gemini quota restriction; no workers are dispatched.

- **Archive versus deployed truth:** exact current packs are preserved independently from newer workspace changes; every archived file is hashed. New work belongs only to the new-version tree. Detect concurrent source changes during capture; never overwrite a frozen archive.
- **API/schema compatibility:** multiple addons pin old beta interfaces. Inspect the entire selected stack and match actual exported APIs; a successful executable boot alone is insufficient.
- **Qualification validity:** the32-pearl source already invalidates its old certificate, and the engine change invalidates assumptions even for unchanged code. Require new actual source/image-bound evidence and retain old receipts as history.
- **World preservation:** newer engines may change storage. Use a copy and a clean paired backup; rollback uses the old original, never a downgraded candidate DB.
- **Parallel planning:** teams/shelves/funding plans must survive but are not implementation scope. Keep the root workspace and unrelated edits intact, with explicit new-version ownership to prevent drift.
- **Resource limits and client proof:** all new finite tests must be counted. A headless PASS does not establish iPad menu/audio rendering or full previously gated arena/power release readiness.

## Acceptance and reporting

The old version is independently restorable from the preserved packs/assets/source/evidence and external paired runtime backups. The new version has reproducible source/runtime/dependency pins, verified packages, a feature/test matrix, actual new-engine receipts, an unchanged old archive, and an accepted iPad connection to the promoted Creative server. No required failure is hidden, no old test is rebranded, no plans are called implemented and no unrelated seed/source edits are lost. Update version indexes and CODEX_HANDOFF with exact paths, approval, budgets, hashes and limitations. Do not commit or push automatically.

Relative complexity: high, primarily compatibility and native requalification rather than new feature development. The preservation stage is complete; candidate implementation and the proposed additional test allowance await approval of this concrete plan.
