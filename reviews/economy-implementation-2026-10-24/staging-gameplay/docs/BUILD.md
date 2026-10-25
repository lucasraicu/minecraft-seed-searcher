# Central Bank & Player Economy — Build and Packaging Documentation

This document describes the foundation build pipeline, packaging tooling, asset structure, and verification procedures for the **Central Bank & Player Economy** Minecraft Bedrock addon.

## 1. System Requirements & Pinned Dependencies

The build environment requires Node.js (v20+) and Python 3 (stdlib only).

| Component | Pinned Version | Purpose |
| --- | --- | --- |
| Node.js | v20.20.2+ | Tooling runtime and build orchestration |
| TypeScript | `5.9.3` | Strict TypeScript compiler (`tsc --noEmit`) |
| esbuild | `0.25.12` | High-speed ESM bundling and API externalization |
| `@minecraft/server` | `2.10.0` | Bedrock Script API type definitions |
| `@minecraft/server-ui` | `2.2.0` | Bedrock Script UI type definitions |
| Python | 3.10+ (stdlib) | Deterministic ZIP packaging and structural archive validation |
| Bedrock Target | BDS `1.26.52.3` | Target production Bedrock Dedicated Server |

> [!IMPORTANT]
> Dependencies are prepared in an isolated environment by the coordinator. Workers do not install or modify dependencies.

## 2. Directory Structure

```text
server-addons/economy/
├── package.json                   # Project metadata and npm scripts
├── tsconfig.json                  # Strict TypeScript compiler options
├── .gitignore                     # Ignore dist/, build/, node_modules/
├── src/
│   └── main.ts                    # Maintenance-only bootstrap source
├── economy_bp/                    # Behavior Pack
│   ├── manifest.json              # BP manifest with linked UUIDs & Script API deps
│   ├── pack_icon.png              # Behavior pack icon (64x64 PNG)
│   ├── scripts/
│   │   └── main.js                # Compiled ESM bundle (externalizes Minecraft APIs)
│   ├── items/
│   │   └── bank_card.json         # economy:bank_card item definition
│   ├── entities/                  # Minimal valid entity definitions
│   │   ├── teller.json            # economy:teller NPC entity
│   │   └── display.json           # economy:display floating leaderboard entity
│   ├── texts/
│   │   ├── en_US.lang             # BP localization
│   │   └── languages.json         # Language list
│   └── structures/
│       └── bank.mcstructure       # Exact 271,242 byte bank structure (IMMUTABLE)
├── economy_rp/                    # Resource Pack
│   ├── manifest.json              # RP manifest linked to BP UUID
│   ├── pack_icon.png              # Resource pack icon (64x64 PNG)
│   ├── textures/
│   │   ├── item_texture.json      # Item texture atlas mapping economy_bank_card
│   │   └── items/
│   │       └── bank_card.png      # 16x16 pixel card icon
│   ├── entity/                    # Client entity definitions
│   │   ├── teller.entity.json     # Client renderer for economy:teller
│   │   └── display.entity.json    # Client renderer for economy:display
│   └── texts/
│       ├── en_US.lang             # RP localization strings
│       └── languages.json         # Language list
├── tools/
│   ├── check.mjs                  # Central check runner dispatching all modes
│   └── packaging/
│       ├── generate_assets.py     # Python stdlib PNG generator (card + pack icons)
│       ├── builder.mjs            # esbuild bundling helper
│       ├── validator.mjs          # Pack and manifest validation rules
│       ├── packager.py            # Python stdlib ZIP packaging & structural validation
│       └── verifier.mjs           # Distribution checksum and archive verifier
├── tests/
│   └── packaging/
│       └── run_tests.mjs          # 23 positive and negative regression tests
├── docs/
│   └── BUILD.md                   # This documentation file
└── dist/                          # Generated distribution deliverables
    ├── Central_Bank_Economy.mcaddon
    ├── economy_bp.mcpack
    ├── economy_rp.mcpack
    ├── Central_Bank_Economy_BDS.zip
    ├── SHA256SUMS
    └── build-metadata.json
```

## 3. Preserved Bank Structure

The physical bank building structure is stored at:
`server-addons/economy/economy_bp/structures/bank.mcstructure`

- Size: exactly `271,242` bytes
- SHA-256: `6b88ac76da283002f465f0094832d6f50b1cb070996280ca75f2f153aad3b7f3`

All packaging and validation steps verify this exact hash. The structure is never modified or regenerated.

## 4. Manifests and Linked UUIDs

The behavior and resource packs are bound by stable, cross-linked UUIDs:

- **Behavior Pack Header UUID**: `8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d`
- **Behavior Pack Script Module**: `0b5d4c36-7f8a-4e9d-1c23-4a5b6c7d8e9f` (entry: `scripts/main.js`)
- **Behavior Pack Data Module**: `9a4c3b25-6e7f-4d8c-0b12-3f4a5b6c7d8e`
- **Resource Pack Header UUID**: `1c6e5d47-8a9b-4f0e-2d34-5a6b7c8d9e0a`
- **Resource Pack Module UUID**: `2d7f6e58-9b0c-401f-3e45-6b7c8d9e0a1b`

The BP explicitly depends on the RP header UUID, and the RP explicitly depends on the BP header UUID.
Furthermore, the BP manifest pins `@minecraft/server` to `2.10.0` and `@minecraft/server-ui` to `2.2.0`.

## 5. Build and Check Modes

The check runner `tools/check.mjs` dispatches the 6 exact modes supported by the npm scripts:

```sh
# 1. Typecheck: Runs tsc --noEmit in strict mode
node server-addons/economy/tools/check.mjs typecheck

# 2. Build: Compiles TypeScript with esbuild, externalizing Bedrock APIs
node server-addons/economy/tools/check.mjs build

# 3. Validate Pack: Inspects manifests, linkages, bank hash, textures, and assets
node server-addons/economy/tools/check.mjs validate:pack

# 4. Package: Uses Python stdlib zipfile to emit deliverables and validate archives
node server-addons/economy/tools/check.mjs package

# 5. Verify Dist: Verifies SHA256SUMS and validates all archives in dist/
node server-addons/economy/tools/check.mjs verify:dist

# 6. Test: Executes the test suite (positive checks + negative regression tests)
node server-addons/economy/tools/check.mjs test
```

## 6. Scope Clarification

> [!NOTE]
> This milestone establishes the complete build, bundling, asset, packaging, and validation foundation. The source file `src/main.ts` operates as a truthful maintenance bootstrap that reports maintenance status. Full gameplay features (dual-layer bank protection, diamond/coin teller UI, player shop stalls, offline transactions, floating display, and advancement milestone #8) are planned for implementation in subsequent runtime phases.
