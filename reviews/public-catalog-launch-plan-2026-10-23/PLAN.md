# Public catalog launch and local workspace implementation plan

Date: October 23, 2026. Status: completed plan, independently reviewed at High reasoning; ready for implementation approval. [Review and resolutions](REVIEW.md). This request authorized planning only.

## 1. Required outcome

Keep one codebase with two explicit application builds:

| Behavior | Local workspace | Online public site |
|---|---|---|
| Personal Search, run history, telemetry, sweep controls | Available, preserving existing behavior | Absent from UI, assets and API |
| Public Catalog and its four pillars | Available | Available |
| Feature selection, maps, details, comparison, favorites, export | Query saved catalog records | Query saved catalog records |
| Populate catalog from personal sweep through existing opt-in bridge | Preserved; independent catalog processing can finish asynchronously | No producer or control route reachable |
| Harvest status and pause/resume/allocation controls | Local operator area | Absent |
| Publish a new catalog generation | Existing private/offline workflow | Receive a prepared release; never generate missing data in response to a visitor |

The four public pillars remain **Realm/Server Seeds, Presets, Personalized Selection, and Rare Seeds**. Personalized Selection means filtering and ranking existing catalog records; it is not Personal Search.

Seed records, predictions, algorithms and scoring semantics are accepted inputs. No Minecraft accuracy audit, new seed campaign, algorithm rewrite, persistence redesign or GPU work belongs to this plan. Web-boundary checks still cover exact seed serialization, access control, bounded resource use and release recovery.

“Stored data only” permits ordinary request validation, integrity checks, filtering, ranking saved summaries, pagination and drawing saved map geometry. It forbids world generation, seed sweeps, extraction, refinement jobs, new terrain sampling and data regeneration on a cache miss. Unavailable information remains unavailable. Precomputing every possible filter combination is unnecessary.

This run delivers an implementation plan, not a deployment or code change.

## 2. What the inspection established

Baseline: primary workspace HEAD `a5374ea3d2a2b21729fc9adbd7309dad8c761ee1`, with inherited uncommitted backend changes. Existing services were listening on loopback ports 3000, 3001 and 5173. The concurrent task integrated its HTTP foundation during this review; findings below distinguish that change from the initial private preview.

| Finding and evidence | Required response |
|---|---|
| `web-ui/src/App.tsx` defaults to Sweep, imports personal components and exposes both workspaces in one entry. `main.tsx` always imports it. | Separate build entry graphs; do not merely hide a navigation tab. |
| `CatalogWorkspace.tsx` imports/renders `PublicHarvestStatus.tsx`, which polls automation status every three seconds and can allocate another compute budget. Browser inspection confirmed the controls. | Move the operator panel outside the shared catalog and mount it only in the local shell. |
| `useCatalogState.ts` initializes through `/api/catalog/status`; the existing public-boundary plan denies that route. | Initialize the public catalog from explicitly public metadata without exposing operator status. |
| Initial standalone `catalog/http_server.py` used private `ThreadingHTTPServer` dispatch, including automation controls. Concurrent work has now added public allowlists, `SmallBoundedHTTPServer` and explicit public mode; the shared private adapter still supports operator routes. | Reuse the integrated foundation. Prove the deployed process selects public mode and the proxy enforces the same boundary. |
| `automation_query.py`, `service.py` and `query_workers.py` serve stored observations with bounded query processing; selected rows can be ranked at request time. | Preserve this serving path. Prove public requests cannot cross into producer code. |
| `App.tsx`, `utils/sweep.ts`, `utils/network.ts` and `catalog/bridge.py` already connect an opt-in local sweep to catalog population. | Retain the local integration, including its private automation-status root lookup. Do not move that lookup into the public entry. |
| `ArtifactStore` creates root/staging directories; legacy `SegmentedCatalog` has write-oriented initialization. | Qualify startup and reads on an actual read-only published release. Add only a narrow read-only opening path if needed. |
| Desktop browser shows private-pilot labels, raw scoring IDs, a snapshot option with a missing layout count, and a large operator block before discovery controls. | Correct public presentation and information hierarchy using existing components. |
| Seed strings, signed-64 validation, request cancellation and dialog-focus helpers already exist. | Preserve and extend their relevant tests instead of replacing them. |
| Previous serving measurements include slow broad queries and timeouts under a one-process concurrent benchmark. | Test the actual public configuration; do not equate precomputed data with unlimited serving capacity. |

These are confirmed integration/launch gaps. They are not a claim that the loopback-only application is currently exposed to an Internet attacker.

## 3. Implementation batches

### A. Separate local and public entry points — medium

**Files:** `web-ui/src/main.tsx`, `App.tsx`, `catalog/CatalogWorkspace.tsx`, `catalog/PublicHarvestStatus.tsx`, `utils/network.ts`, `vite.config.ts`, `package.json`; small new public/local entry modules and `utils/network_operator.ts`.

1. Keep the current local application, naming its navigation **Personal Search** and **Public Catalog**. Preserve the existing opt-in catalog population controls and sweep behavior.
2. Add a public entry that imports only shared catalog components. Use explicit Vite build entry selection with separate output directories. Local development remains local; the deployment command builds public explicitly. Missing/invalid release mode must fail, and the deployment must verify the artifact's mode.
3. Remove `PublicHarvestStatus` from `CatalogWorkspace`; mount it from the local application as an operator panel. Move `resolvePublicCatalogRoot` into local-only `utils/network_operator.ts`; preserve its behavior and existing callers. Avoid importing operator code through public barrels or shared helpers. Verify all emitted public chunks, not just the entry file.
4. The public root opens catalog discovery. A public `#sweep` URL cannot enable another mode; old `#catalog?snapshot=...&world=...&layout=...` links continue to work. Do not use localStorage, query strings or a browser-controlled flag as an access boundary.
5. Preserve one shared catalog UI and existing React/Tailwind infrastructure. No second copy of the catalog, new router framework, authentication framework or generalized permissions framework.

**Acceptance:** both builds typecheck and build; local controls and bridge payloads remain intact; all public emitted assets and browser requests exclude personal/automation controls. Public direct-link/reload/back navigation works and produces no sweep/status/automation requests. A browser-edited URL cannot reveal Personal Search. Backend denial remains mandatory even when the public bundle is correct.

### B. Make catalog initialization compatible with public access — small/medium

**Files:** `catalog/useCatalogState.ts`, `api.ts`, `types.ts`, `CatalogWorkspace.tsx`, narrow `src/seed_search/catalog/service.py` metadata response changes and `web/catalog_routes.py` only where necessary.

1. Stop using operational `/status` for public startup. Add `current_snapshot_id` to unscoped `/capabilities` consistently across every supported storage format, then use the existing `/snapshots` metadata for that exact ID. Keep requested snapshot identity distinct from the current publication. Preserve an explicit historical snapshot in a shared link; do not silently substitute the newest or last-sorted item. This is a small additive API contract, not a new endpoint.
2. Provide only public fields: snapshot ID, supported feature metadata, existing world count, declared game version and availability. Do not include filesystem roots, process IDs, queues, budgets, private run IDs or stack traces. Show unavailable counts as unavailable rather than fabricated numbers.
3. Treat missing/invalid current metadata as a recoverable catalog-unavailable state. Abort obsolete requests on navigation/filter changes and keep result, detail, comparison and cursor identities pinned to their snapshot.
4. Update local consumers of the shared catalog initializer too, while preserving the separate local operator endpoint used by `resolvePublicCatalogRoot`.

**Acceptance:** public initialization succeeds with `/status` and both automation endpoints blocked; empty/missing/corrupt release states are understandable; concurrent publication cannot mix generations in a page; historical links either resolve exactly or return a clear unavailable result.

### C. Enforce the public boundary at backend and proxy — medium; reuse existing work

**Files:** `src/seed_search/catalog/http_server.py`, `web/catalog_routes.py`, relevant serving methods in `catalog/service.py`, `tests/catalog/test_http_catalog.py`, proposed `test_public_http_boundary.py`, and `deploy/catalog-local/`.

The older approved `reviews/remaining-audit-work-2026-10-23/PLAN.md`, batch D, already owns this foundation. Worker `5bdab4fca1ae` supplied the HTTP patch; the other coordinator has integrated it with corrections and records 28 passing semantic checks in the handoff. This planning run confirmed the new source exists but did not rerun those checks. Reuse that work and its review `8fab1927ffc4`; coordinate further edits rather than commissioning a competing HTTP server change.

Public API under `/api/catalog/`:

| Method | Paths | Meaning |
|---|---|---|
| GET | `capabilities`, `products`, `snapshots`, `detail` | Public catalog metadata and saved detail |
| POST | `query`, `product-results`, `biome-scope` | Bounded reads of stored records; POST does not authorize writes |
| OPTIONS | Only the corresponding allowed methods/paths | Deliberate preflight handling |
| All other combinations | Including `status`, `automation-status`, `automation-control`, all sweep/BDS/system/personal endpoints | Reject before body parsing or dispatch |

1. Enforce the same deny-by-default boundary in the standalone backend and reverse proxy. No generic `/api` proxy to the personal server; no fallback to `web/server.py` or a directory server exposing the repository.
2. Retain strict JSON/schema validation, body limits, cursor binding, safe artifact paths and generic client errors. Test duplicate framing headers, encoded paths, alternate methods, unknown fields, forged cursors, traversal and injection inputs against the actual adapter. Fix confirmed failures only.
3. Bound connections before request-thread creation; header/body/response time, query admission, worker count, cache memory and response size all need limits. Confirm coverage for product/detail/snapshot/biome-scope reads as well as `/query`. Exercise absolute read deadlines, not only inactivity timeouts.
4. Configure same-origin HTTPS, exact Host/Origin policy, trusted forwarding headers, bounded rate limits and appropriate browser headers. Build and test CSP against actual SVG maps, downloads and styles; restrict framing and content-type sniffing. Keep private APIs noncacheable; cache only explicitly safe immutable responses/assets.
5. Public deployment is anonymous catalog browsing with device-local favorites. No login/password reset/MFA/session subsystem is required for this scope. Privileged functions remain in the private operator environment; do not publicly host a hidden admin route.

**Acceptance:** direct backend and proxied denial tests pass; denied calls never reach an administrative handler; allowed requests succeed; overload returns bounded 429/503 responses and recovers; malformed requests cannot create unbounded threads or monopolize connections. The public service has no network route to the personal backend.

### D. Publish stored data as a read-only release — medium

**Files:** existing catalog publication/store/artifact entry points, narrow read-only adapters if required, `deploy/catalog-local/`, deployment/recovery documentation. Coordinate changes to `store.py` and `artifacts.py` with the existing storage task.

1. Keep catalog production private/offline. Export only the selected immutable catalog generations and their required referenced artifacts/contracts; exclude personal runs, queue/control databases, credentials and repository files from the deployed data release.
2. Use the existing snapshot identity/current binding and retention rules. Define which historical snapshots are exported so old links have an explicit supported lifetime. Do not choose “latest” by hash or directory order.
3. Serve a versioned release directory mounted read-only, with separate bounded runtime scratch/log storage where necessary. Test the actual readers first: constructor directory creation is a risk, not proof that already-existing directories fail. Where required, add an explicit reader mode that never creates staging directories, migrates schema or changes journal mode; open included SQLite databases with read-only URI semantics and a compatible prepared journal state. The service account cannot edit catalog contents, start producer jobs or access personal data. Do not globally replace writable local store behavior.
4. Missing map/biome/summary data returns the existing unknown/unavailable state. No regeneration, extraction or harvest fallback is allowed. Existing bounded query worker processes are allowed; producer processes are not.
5. Switch the public current release only after required assets and their integrity references are present. Retain the prior complete release for rollback and validate a restored copy. Use a coordinated backup/export for any included SQLite database rather than copying a live DB file alone.

**Acceptance:** representative public reads work on a genuinely read-only filesystem with producer entry points configured to fail if called; hashes/files remain unchanged after requests; a missing artifact does not trigger computation; interrupted publish and rollback never expose a mixed release. Preserve local population through existing bridge tests, using temporary fixture roots rather than a new natural seed search.

### E. Refine the existing catalog into a public product — medium

**Files:** `index.css`, public entry/header, `CatalogWorkspace.tsx`, `catalog/pillars/index.tsx`, `LaunchProductList.tsx`, `FilterBuilder.tsx`, `CandidateCard.tsx`, `DetailModal.tsx`, `SvgMap.tsx`, `CompareModal.tsx`, `FavoritesDrawer.tsx`, `QueryExportModal.tsx`, `useDialogFocus.ts`, `web-ui/index.html` and favicon assets.

1. Public header: product name, four pillars, Favorites and Compare. Move snapshot IDs and technical metadata into an expandable details area while retaining snapshot-pinned links. Remove private-pilot and operational labels from the public build.
2. Use consistent typography, spacing, restrained surfaces, emerald accents, control sizes and focus states. Keep the current design foundation; add only shared primitives actually reused. Review one catalog/results/detail slice on desktop and mobile before propagating styling.
3. Put discovery first: clear pillar descriptions, human-readable scoring names, a concise filter summary and **Find matching seeds** action. Keep Required/Preferred rules and advanced scopes available. Explain once that results come from the saved catalog. Do not describe selection as live seed generation.
4. Keep seed values fully visible/copyable, show dimension/coordinates and existing evidence labels clearly, and preserve maps/compare/favorites/export. Keep research-participant/operator request exports in the local workspace; public export concerns saved seeds and selections. No new claims of certification or invented counts. Hide unavailable controls only when the capability contract says they cannot be used; otherwise provide an actionable reason.
5. On narrow screens, make filters collapsible, actions reachable, and detail/compare views fit the viewport. Provide keyboard-accessible map controls or equivalent coordinate/structure lists; do not require drag or hover alone. Reuse focus restoration and test modal stacking, Escape, tab order, status announcements, contrast, zoom and reduced motion.
6. Handle loading, no matches, offline/API failure, busy/timeouts, unavailable snapshots, copy failure and localStorage quota failures without wiping user choices. Bound favorite-import file size before reading/parsing. Preserve signed-64 seeds across JSON, copy and sharing; explain spreadsheet precision limits for CSV rather than claiming CSV quoting guarantees exact spreadsheet import.
7. Set public page title/description/favicon and useful error copy. Add concise storage/privacy information based on actual localStorage/logging behavior and accurate affiliation wording. Check applicable Minecraft asset/brand terms before release. Preserve hash-link compatibility; per-seed search indexing/SSR is not a prerequisite or an implied feature.

**Acceptance:** all four pillars and feature combinations remain usable; real browser flows pass at 390, 768 and 1440 CSS-pixel widths and keyboard/zoom checks; no unintended horizontal page overflow; full seed values survive copy/share/export; WCAG 2.2 AA checks are documented rather than inferred from an automated score. Cosmetic changes cannot remove functionality or evidence qualifiers.

### F. Finish security, performance and operational qualification — medium

**Files:** existing dependency lockfiles, release/proxy configuration, focused regression tests, minimal CI workflow and deployment runbook. No broad package updates or new infrastructure by default.

1. Scan source, release assets, intended data export and relevant Git history for secrets, with redacted findings. Check actual deployed dependency/runtime advisories and resolve exposed findings; reuse prior receipts only for unchanged inputs. Do not label source maps or old dependencies vulnerabilities merely because they exist.
2. Test the actual public production bundle behind the local TLS proxy from batch C. Run build/typecheck/lint, relevant catalog UI/API tests and browser interaction checks. Local Personal Search smoke checks preserve controls and saved-state access without starting a new campaign.
3. Measure load/interaction/bundle size and API latency on a copied catalog. Reuse the existing bounded HTTP benchmark tooling; do not build another performance framework. Initial bounded qualification: 60 seconds each at 1, 2 and 4 concurrent read clients, using a fixed mix of query/product/detail calls and cold/warm observations. At 1–2 clients, require supported requests to succeed within the existing 10-second service budget; at 4, explicit bounded overload rejection is acceptable and recovery is required. Record p50/p95, errors, CPU/RSS and release identity. This is a proposed small qualification gate, not a claim about real traffic capacity. If it fails, fix the measured serving issue or keep launch blocked; never relax the gate silently.
4. Reuse the existing projection/performance work if independently verified. Do not require GPU delivery or another database engine to ship a stored catalog. Preserve artifact integrity checks; improve query serving only where measurements justify it.
5. Add minimal structured request/error logs with redaction, separate operator health/readiness checks, resource/error alerts, log retention and a rollback/recovery procedure. Readiness checks the prepared release, not a seed-generation job. Keep logs/metrics private.
6. Document exact public build/start commands and artifact selection. Add a CI check preventing deployment of the local build, rerun dependency/secret checks, and verify public route denial and release contents. Configure least-privilege deployment credentials outside the browser bundle.

**Acceptance:** no unresolved launch-blocking exposure; exact public build and read-only release tested together; reproducible checks and rollback; logs do not expose secrets/private paths. Final live-domain/TLS/proxy verification is a separate release gate on the chosen host. Local success alone is not a public-production GO.

## 4. Order, ownership and conflict handling

| Order | Owner and writable scope | Dependency |
|---|---|---|
| 1 | Codex: reconcile ongoing HTTP/storage task receipts and define public metadata fields | Required before overlapping edits |
| 2A | One Gemini High frontend worker: batches A/B frontend files, then E | Metadata contract agreed; first visual slice reviewed before broad polish |
| 2B | Existing HTTP owner / one Gemini High backend worker: B backend, C and D | Reuse existing boundary patch; serialize any storage edits with storage owner |
| 3 | Codex: integration, focused regression, bundle inspection and F; bounded worker verification if useful | Both paths integrated |
| 4 | Codex: release evidence and GO/NO-GO report | All acceptance gates; actual deployment details available |

Use at most two workers for this implementation and fewer while other approved workers occupy relevant files. Isolated snapshots must include relevant dirty changes. Workers do not merge, push, run live searches or restart services. Preserve inherited edits and ongoing CPU/storage/GPU work. This plan neither duplicates nor declares that separate goal complete.

## 5. Verification evidence and remaining unknowns

Completed for planning: source/route/import review; loopback listener inspection; real desktop Chrome catalog inspection; three existing Node suites passed (`test_catalog_ui_contracts.cjs`, `test_catalog_pillar_interactions.cjs`, `test_catalog_pillars.cjs`); `npm run lint` exited zero with existing warnings; `tsc --noEmit -p tsconfig.app.json` passed. These are baseline checks, not implementation acceptance. Existing reports provide historical frontend build and bounded serving evidence.

Not performed in this run: seed validation, full dependency/secret audit, full browser/mobile/accessibility audit, new load testing, production deployment or code modifications. A bounded earlier repository secret scan is not proof that the eventual release contains no secrets.

Reuse focused tests in `tests/catalog/test_http_catalog.py`, `test_query_workers.py`, `test_result_cache.py`, `test_service.py`, `test_harvest_bridge.py`, existing `tests/test_catalog_*.cjs`, and the concurrent HTTP-boundary tests once accepted. Add tests for mode separation, public bootstrap, no-producer execution, read-only release and any actual regression; do not duplicate broad Minecraft correctness suites.

Hosting/domain, expected peak traffic, hardware and retention/backup policy are not established by this request. They are inputs required for final deployment sizing/configuration, not excuses to delay the local/public code separation. No specific provider, login system, billing system or new production infrastructure is assumed.

Track each applicable security/UX/release check as PASS, FAIL, NOT APPLICABLE or NOT VERIFIED, with evidence. Current decision: **implementation plan only; public launch remains NO-GO until the specified boundary and release checks pass**.

References: [existing HTTP/storage plan](../remaining-audit-work-2026-10-23/PLAN.md), [previous implementation/serving report](../audit-implementation-2026-10-22/REPORT.md), [bounded publication audit](../repository-publication-2026-10-22/REPORT.md). Use applicable [OWASP ASVS 5.0 requirements](https://asvs.owasp.org/) for security verification and [WCAG 2.2](https://www.w3.org/TR/WCAG22/) for accessibility. Neither reference adds unrelated features to this scope.
