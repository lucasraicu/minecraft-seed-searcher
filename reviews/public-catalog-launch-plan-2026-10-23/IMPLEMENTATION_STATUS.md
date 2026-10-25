# Public catalog frontend delivery

Latest successor: [Impeccable polish delivery](IMPECCABLE_REPORT.md), completed October 23. Use its 38-file frontend-only archive and patch; the earlier artifacts below remain historical checkpoints. Main metadata adapter source now matches the isolated version; its running-service rollout still belongs to the backend owner.

October 23, 2026. **Frontend implementation and its focused verification are complete in the isolated worktree. Main-workspace integration and public deployment are not performed.** The reviewed plan was subsequently approved for implementation; the planning-only wording in PLAN.md describes the earlier planning run.

- Source: `/Users/lucasraicu/Downloads/minecraft-public-ui-20261023`.
- Evidence and archives: `/Users/lucasraicu/Downloads/minecraft-public-ui-evidence-20261023`.
- Live local public preview: <http://127.0.0.1:5175/#catalog>. This is a loopback demonstration using copied catalog data, not Internet hosting.
- Main workspace: source files and original services remain unchanged by this frontend task. Only this review directory and the shared handoff were updated here.

## Delivered behavior

| Local workspace | Public build |
|---|---|
| Personal Search and Public Catalog navigation | Catalog only, with four discovery pillars |
| Existing opt-in sweep population and private operator controls retained | Personal/sweep/operator code excluded from the import graph and emitted JavaScript |
| Existing local server connections preserved | Public catalog routes only; unsupported routes show an unavailable page |
| Shared catalog filters, maps, detail, favorites, comparison and exports | The same shared catalog UI, querying stored observations |

Filtering, ranking, pagination and rendering saved geometry remain request-time reads. The UI does not generate worlds, sweep seeds, refine candidates or regenerate missing observations. Seed accuracy and algorithm correctness were accepted inputs and were not audited.

Public startup now requires an explicit published snapshot ID from capabilities, then loads metadata for that exact snapshot. It never falls back to operational status, list order or hardcoded feature availability. Current v3 query metadata is required; unsupported snapshots fail visibly. Existing saved data and its identity readers were preserved, without migration or deletion.

The public presentation has readable names, saved-data explanations, expandable technical details, mobile filters, full-width seed values in detail dialogs, import size limits, CSV precision guidance, local-storage information and affiliation wording. Retired research enrollment and old filter/product UI branches were replaced. No dependencies, router framework, account system or duplicated catalog application were introduced.

Build commands are documented in `web-ui/README.md`. `build:public` produces `dist-public`; `build:local` produces `dist-local`. Vite reserves the mode name `local`, so the local scripts explicitly use `workspace`. Unknown modes fail. Each output has one mode manifest; the public chunk check rejects private endpoint/control strings. A minimal CI workflow runs the relevant frontend checks; it has not yet run on GitHub because nothing was committed or pushed.

## Verification

| Check | Result and evidence |
|---|---|
| Python metadata/service/public boundary/web hardening | **PASS: 42 tests**, 18.60 seconds; `final-python-checks.log` |
| Frontend regression suites | **PASS: 14 Node suites**; individual commands/results in `node-checks.json` |
| Public and local TypeScript builds | **PASS**; final public output contains one JS chunk plus CSS and its public mode manifest |
| Public import graph and emitted chunk isolation | **PASS**; private personal/operator imports and endpoint tokens excluded |
| Lint | **PASS exit status, warnings remain**; `final-lint.log`, including existing React and hook advisories |
| Dependency audit | **0 reported advisories** in the unchanged lockfile; `npm-audit.json` |
| Bounded source/bundle secret-pattern scan | **No matches**; not a full history or release-data audit |
| Browser public flow | **PASS**: bootstrap, four pillars, feature selection, query, detail/map, snapshot link reload, favorites persistence, comparison, Escape, exact 19-digit seed copy and JSON download |
| Browser local flow | **PASS**: Personal Search read-only view and catalog with paused operator status; no new live sweep was started |
| Responsive checks | Phone 390px and tablet 768px had no horizontal page overflow; saved images in evidence. Final attempted 1440px recapture used a stale viewport handle and cannot substantiate a fresh 1440px check. Full zoom/contrast/WCAG audit remains unverified. |
| Public browser request log | Observed requests use only allowed catalog metadata/query/detail/product routes; no personal or operator requests |
| Patch/archive checks | **PASS**: 39 owned files, zero primary-file drift, all three patches pass `git apply --check`; every archived source file matches its manifest hash |

Python command, run from the isolated source with `PYTHONPATH=src` and the existing repository virtual environment:

```sh
python -m pytest -q tests/catalog/test_public_bootstrap.py tests/catalog/test_service.py tests/catalog/test_public_http_boundary.py tests/test_web_server_hardening.py
```

The first isolated Python run lacked the existing ignored native binary. That environment issue was corrected by copying the existing binary into the isolated checkout; the final 42-test run passed. No main native rebuild or seed campaign was run. Public metadata scoping also avoided loading every historical archive at bootstrap. Observed copied-data timings (metadata about 0.14s, one broad query 4.29s, one detail 4.59s) are individual observations, not a load benchmark or SLA.

## Independent review and corrections

Gemini workers `bdd520dff589` (entry/build/bootstrap), `4fe54793e0dd` (presentation), and `04238fac9692` (current filters) all finished successfully at `gemini-3.8-flash-high --effort high`, exit 0, no denied actions. Codex reviewed and integrated their changes into the isolated worktree, removed proposed compatibility arguments and production test fixtures, and independently ran the final checks. `WORKER_RECEIPTS.json` records actual checks and exposed usage. At most two coding workers ran concurrently.

Final independent High review `c72fc3671eb9` was inspection only. Codex resolved its findings:

1. Invalid snapshot links can recover through the root catalog route; root navigation returns to the published snapshot.
2. Closing detail preserves the selected snapshot in the URL.
3. Published identity is retained independently from snapshot-specific capabilities. The suggested duplicate backend lookup/field merge was unnecessary and was not added.
4. Capabilities for an unavailable explicitly requested snapshot return 404.
5. Browser-history dismissal clears stale detail errors; obsolete navigation failures cannot overwrite newer state.

Navigation/race regressions and the missing-snapshot test pass. The earlier worker `0f60d49c997f` was cancelled before integration when the user clarified no fallbacks. Submission `e72bd271ea7e` exceeded the bridge context limit before execution; its bounded retry succeeded. No quota/authentication failure occurred. All frontend workers are terminal.

## Archives and coordinated integration

Archives are available without Git:

- `frontend-checkpoint-20261023.tar.gz`: before/after copies of all 39 changed files, source hashes, full patch and separate frontend/backend patches.
- `public-catalog-ui-20261023.tar.gz`: the tested public build only; it does not include catalog data or a deployment server.
- `DELIVERY_MANIFEST.json`, `DELIVERY_CHECKS.json`, test logs, screenshots, worker receipts and the isolated source remain alongside them. The original copied catalog remains separate; these archives are not a full repository/database backup.

`frontend-complete.patch` contains the complete change. `frontend-only.patch` and `public-metadata.patch` split frontend from the small service/route/test adapter. All pass apply checks against the primary workspace at delivery. **Do not apply the full patch and then the split patches.** Recheck primary drift immediately before integration; other Codex work can continue changing the repository.

The metadata adapter adds `current_snapshot_id` to unscoped capabilities, exact `snapshot_id` selection on snapshots, and explicit missing-snapshot handling. It does not change storage formats or query algorithms. Replacing the live frontend before its backend runs this adapter would break catalog bootstrap. Therefore the main source was not overwritten and its original ports 3000, 3001 and 5173 were not restarted. The backend owner should incorporate this adapter with its approved rollout, then integrate the frontend and rerun the focused checks. This is a concrete, tested handoff rather than an automatic main-workspace merge.

Temporary local test servers on 3012/5174 were stopped after verification. The retained public preview uses PID 93036 on 3011 and PID 91477 on 5175, both loopback and reading the disposable catalog copy. Original PIDs 91321/22035/17880 were preserved. Restart instructions for the preview are in the external evidence folder; these PIDs must be reconciled before any later cleanup.

## Remaining public-launch gates

**Public launch remains NO-GO.** Frontend completion does not replace the concurrent backend/storage/deployment qualification:

1. Integrate the matching backend and frontend together, preserving the other Codex's edits.
2. Qualify the actual read-only published data release, immutable assets, unavailable-data behavior and restore/rollback. This preview uses a writable copy and can create SQLite sidecars.
3. Finish actual reverse-proxy/TLS/host/origin/header limits and public-host denial/overload checks, then measure serving load on the chosen host. The disposable Python preview is not that production proxy.
4. Finish full release-data/secret checks and the remaining accessibility/1440px/zoom checks. No WCAG certification or whole-interface security certification is claimed.

CPU/storage performance, fixed-SQLite adoption, GPU work and actual deployment remain owned by the other Codex and are not declared complete here. There was no live search, data migration, main-service restart, commit, push or Internet publication by this task.
