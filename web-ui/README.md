# Seed Catalog UI

The public build contains the shared catalog only. The local workspace also contains Personal Search, the existing opt-in catalog population controls, and operator status.

```sh
npm ci
npm run dev:local       # loopback workspace; personal :3000, catalog :3001
npm run build:local     # dist-local; never deploy this directory
npm run build:public    # dist-public
npm run verify:chunks  # reject private controls/API strings in public JavaScript
```

`npm run build` also produces the public artifact. The local script uses Vite mode `workspace` because Vite reserves the name `local` for environment files. Unknown modes fail. Each output has one `mode-artifact.json`; deployment must check `mode == public` and serve only `dist-public`. Dependencies are unchanged.

Public boot requires `/api/catalog/capabilities` with `current_snapshot_id`, followed by `/api/catalog/snapshots?snapshot_id=<exact ID>`. Scoped capabilities must provide the current feature registry. There is no operational-status or metadata fallback. Unsupported snapshots fail visibly; saved records are not modified. Shared links pin snapshot/world/layout identities.

Only prepared catalog observations are queried. Filtering, ranking, pagination and rendering stored map data do not run a seed sweep. Public deployment must use the standalone catalog server with `--public`, the public route allowlist, and the separately maintained reverse-proxy/read-only-release configuration. A browser bundle is not an API security boundary. Never expose the development server or forward generic `/api` to Personal Search.

Frontend checks (from repository root):

```sh
node tests/test_catalog_public_mode.cjs
node tests/test_catalog_public_ui.cjs
node tests/test_catalog_ui_contracts.cjs
node tests/test_catalog_pillar_interactions.cjs
node tests/test_catalog_biome_expansion.cjs
node tests/test_catalog_v2_filters.cjs
```

The historical filter test filename is retained for existing test runners; its replacement coverage targets the current filter UI. Tests use the dependencies installed in `web-ui/node_modules`. Python-backed pillar rendering additionally needs the repository virtual environment.

Favorites are saved in this browser's localStorage. JSON/CSV exports are downloaded locally. No account or research-participant enrollment is part of the public UI. CSV consumers must import seed values as text to preserve all digits. Server access logging and retention belong to the deployment configuration; the frontend does not promise anonymous server logs.

See `../reviews/public-catalog-launch-plan-2026-10-23/IMPLEMENTATION_STATUS.md` for verification and deployment dependencies. Local frontend completion does not certify a live Internet deployment.
