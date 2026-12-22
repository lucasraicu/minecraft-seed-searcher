# Preserved server framework — Bedrock 1.26.52.3

This is an additive archive. Original working files and live worlds remain in their previous locations.

- `workspace-source/`: captured server addon source, tests, build tools, lockfiles, generated assets, original bank/gazebo structure materials, server documents, plans and relevant server verification evidence. Includes uncommitted/untracked work. No seed-search implementation was copied; the generic BDS launch wrapper retains its historical path for provenance.
- `deployed-packs/`: exact 19 installed packs from the running Creative test server (economy 1.0.7). This preserves the actual currently running artifacts separately from unreleased source.
- `original-addon-archives/`: original user-provided addon archives needed to reproduce vendor overlays.
- `MANIFEST.json`: per-file SHA256 inventories and source-versus-deployed differences. `WORKSPACE_STATUS.txt` records relevant dirty/untracked paths.

Latest source includes the approved 32-pearl Day 12 auction change; deployed 1.0.7 still contains 16. Its historical source-bound auction certificate is stale, so this archive does NOT claim the latest source can pass the packaging qualification gate unchanged. Preserve both states; renew evidence on the new target before deployment.

Teams, shelf storefronts and pending funding/reward work are preserved in their existing implementation/planning states. Presence of a plan does not mean the feature is implemented or qualified. Previously gated arena/power/audio/client acceptance remains gated/unverified where recorded.

Dependency caches, node_modules, bytecode, locks, private runtime configuration and live world/player databases are outside this source archive. Package lockfiles, original addon archives and external backup receipts are preserved. Existing paired world backups remain at their recorded external paths; never downgrade a world already opened by a newer engine. No files were moved, removed, committed or pushed by this preservation.

This is a redacted copy of the original archive. The inventories verify the public files. See [checkpoint notes](../../docs/PUBLIC-CHECKPOINT.md) for the original SHA-256 values. Use the 1.26.60.6 candidate directory for migration work and verify this manifest to detect accidental changes.
