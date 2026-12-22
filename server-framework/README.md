# Server framework versions

This area preserves the Minecraft server framework separately from the seed-search implementation. Existing working files were copied, not moved or deleted.

| Version | Purpose | Status |
|---|---|---|
| `1.26.52.3/` | Preserved current source, plans, original addon archives and exact deployed packs | Redacted public archive. See [checkpoint notes](../docs/PUBLIC-CHECKPOINT.md) |
| `1.26.60.6/` | Version-specific upgrade candidate | Migration verified; Creative server running; iPad join/admin menu confirmed |
| [1.26.71.1](1.26.71.1/README.md) | Central Town RC1, Plain and Player Heads | Offline verification passed. Device acceptance pending |

The preserved version includes all current server addon code, powers/economy/claims/arena/structures, tests, build configuration, relevant server evidence and plans. Teams and shelves retain their actual planning status. The latest source's 32-pearl auction change is preserved; 16 pearls remain only in the archived deployed 1.0.7 artifacts. The upgraded version is to use **32 pearls in two 16-stacks**.

Verify the frozen archive with:

```sh
python3 -B server-framework/tools/verify_archive.py server-framework/1.26.52.3
```

Use a version's own status and verification report before treating it as deployable. Old native evidence is engine-specific and does not automatically qualify a new version. Dependency caches, private runtime configuration and live world/player databases remain outside the source snapshots, at their recorded backup paths. No source archive is permission to commit/push or to replace a live world.
