# Central Bank Economy - Build Guide

## Prerequisites
- Node.js v18+ and npm
- Python 3.10+
- Platform: Linux / macOS / Windows

## Toolchain & Build Sequence
Execute the following sequential commands from the repository root:
1. `npm ci`: Clean install of pinned build dependencies and TypeScript toolchain.
2. `python3 tools/prepare_bank.py --prepare`: Verify reconstructed bank structure hash (`e572d384b4d7a72a5527d0adaa2b883e446587729bdf7c2912fbfebbd0f3cfbe`) and stage pack assets.
3. `npm run typecheck`: Strict compilation check against pinned `@minecraft/server` (2.10.0) and `@minecraft/server-ui` (2.2.0).
4. `npm run build`: Compile TypeScript sources into `BP/scripts/main.js`.
5. `npm run validate:pack`: Validate manifest UUIDs, schema definitions, and file references.
6. `npm run package`: Package behavior and resource packs into distributable bundles.
7. `npm run verify:dist`: Verify archive structure and validate SHA-256 integrity.

## Generated Candidate Artifacts (`dist/`)
- `Central_Bank_Economy.mcaddon`: Combined behavior/resource pack archive.
- `economy_bp.mcpack`: Behavior Pack (Header: `8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d`, Module: `0b5d4c36-7f8a-4e9d-1c23-4a5b6c7d8e9f`, v1.0.0).
- `economy_rp.mcpack`: Resource Pack (Header: `1c6e5d47-8a9b-4f0e-2d34-5a6b7c8d9e0a`, v1.0.0).
- `Central_Bank_Economy_BDS.zip`: Pre-configured server distribution.
- `SHA256SUMS` & `build-metadata.json`: Release digests and build metadata.

## Verification Scope & Limitations
- Mocked Unit Tests: Core (41/41 PASS), Runtime (15/15 PASS), Gameplay (52/52 PASS).
- Strict TypeScript / Packaging: PASS.
- Note: Current `npm test` runs foundation tests; candidate suites are not yet unified in `package.json`.
- Future headless Bedrock qualification (`test:bedrock`) requires explicit CLI flags (`--bds-root`, `--addon`, `--packs`, `--source-world`). Remaining canonical checks are defined in `generated/qualification.json`.
