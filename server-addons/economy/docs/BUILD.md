# Central Bank Economy - Build Guide

## Prerequisites
- Node.js v20+ and npm
- Python 3.10+
- Platform: Linux / macOS / Windows

## Toolchain & Build Sequence
Execute the following sequential commands from `server-addons/economy/`:
1. `npm ci`: Clean install of pinned build dependencies and TypeScript toolchain.
2. `python3 tools/prepare_bank.py --prepare`: Verify reconstructed bank structure hash (`e572d384b4d7a72a5527d0adaa2b883e446587729bdf7c2912fbfebbd0f3cfbe`) and stage pack assets.
3. `npm run typecheck`: Strict compilation check against pinned `@minecraft/server` (2.11.0-beta.1.26.50-stable) and `@minecraft/server-ui` (2.3.0-beta.1.26.50-stable).
4. `npm run build`: Compile TypeScript sources into `economy_bp/scripts/main.js`.
5. `npm run validate:pack`: Validate manifest UUIDs, schema definitions, and file references.
6. `npm test`, then `npm run package`: Package behavior and resource packs into distributable bundles.
7. `npm run verify:dist`: Verify archive structure and validate SHA-256 integrity.

## Generated Candidate Artifacts (`dist/`)
- `Central_Bank_Economy.mcaddon`: Combined behavior/resource pack archive.
- `economy_bp.mcpack`: Behavior Pack (Header: `8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d`, Module: `0b5d4c36-7f8a-4e9d-1c23-4a5b6c7d8e9f`, v1.0.0).
- `economy_rp.mcpack`: Resource Pack (Header: `1c6e5d47-8a9b-4f0e-2d34-5a6b7c8d9e0a`, v1.0.0).
- `Central_Bank_Economy_BDS.zip`: Pack directories, merge examples, and operational guides; no installed server configuration is overwritten.
- `SHA256SUMS` & `build-metadata.json`: Release digests and build metadata.

## Verification Scope & Limitations
- Mocked Unit Tests: Core (41/41 PASS), Runtime (15/15 PASS), Gameplay (69/69 PASS), bank commissioning/protection (16/16 PASS).
- Strict TypeScript / Packaging: PASS.
- Note: `npm test` runs core, runtime, bank, gameplay, strict packaging qualification, and manifest/asset suites. Run `npm run build` before testing a clean checkout.
- Headless Bedrock qualification uses `npm run test:bedrock -- --run --root <ABS_DISPOSABLE_ROOT> --addon <ABS_MCADDON> --packs <ABS_ORIGINAL_PACKS> --source-world <ABS_SOURCE_MCWORLD> --bank <ABS_GENERATED_STRUCTURE> --timeout 90`. The harness requires the pinned local Docker image and refuses a repository/live world root. `--retarget-landclaim-test-copy` explicitly enables the documented two-field patch inside that disposable copy. Remaining canonical checks are defined in `generated/qualification.json`.
