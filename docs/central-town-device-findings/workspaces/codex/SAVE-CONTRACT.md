# Central Town save contract for upgrade and rollback

This contract is published before the persistence patch. It records the current format and the required repair behavior. It does not certify a repaired build.

## Existing Economy format and repair boundary

| Field | Contract |
| --- | --- |
| Stable logical shard | `econ_meta` |
| Bedrock dynamic property for that shard | `bedrock_econ:shard:econ_meta` |
| Master roots | Immutable logical keys `econ_root_<generation>_<seq>_<hash8>`, stored with the same `bedrock_econ:shard:` prefix |
| Metadata pointers | `currentRootKey`, `previousRootKey`, `generation`, `phase`, `rootChecksum`, `rootByteLength` |
| Current and target envelope | `schemaVersion: 3` and `layout: "cow_v1"`. Preserve the envelope, key formats and existing page validation limits. The save-tree change alters how records fit into pages under that format. |
| Publication order | Verify child pages, then write and read back the immutable master root. Publish and read back `econ_meta` last. Keep the previous verified root recoverable. Treat ambiguous publication as a recovery case. |
| Migration boundary | Rebuild only affected categories from verified records. Preserve record contents, funds, custody, receipts and deadlines. Economy feature records can have their own migrations, including Mega and held standings. Preserve the root contract above. |

[Format markers](/Users/lraicu/minecraft-native/1.26.60.6/codex-central-town-combined-afHoLf/server-framework/1.26.60.6/source/server-addons/economy/tools/qualification/cow/constants.mjs:51) · [Root key allocator](/Users/lraicu/minecraft-native/1.26.60.6/codex-central-town-combined-afHoLf/server-framework/1.26.60.6/source/server-addons/economy/tools/qualification/cow/keys.mjs:56) · [Pointer publication](/Users/lraicu/minecraft-native/1.26.60.6/codex-central-town-combined-afHoLf/server-framework/1.26.60.6/source/server-addons/economy/tools/qualification/cow/publication.mjs:592) · [Bedrock property prefix](/Users/lraicu/minecraft-native/1.26.60.6/codex-central-town-combined-afHoLf/server-framework/1.26.60.6/source/server-addons/economy/src/runtime/storage.ts:5)

## Compatibility and rollback

The repaired runtime must read the original candidate and frozen saves and survive a cold restart after repair. Whether the frozen reader can open the **actual repaired output** remains unverified. The shared markers alone do not prove compatibility, and future feature records can have new meanings even under the same envelope. Codex will test cold reopen against the repaired runtime and may test the frozen reader separately for evidence.

The supported rollback is a **whole paired restore**. Before upgrade, obtain a verified, clean-stopped backup of the entire World LevelDB and its world pack lists, paired with the prior behavior packs, resource packs, script permissions, server properties and exact runtime revision. Record a complete file inventory and SHA-256 hashes. Restore that matched set into an empty disposable location and verify the files before a cold boot. A root-pointer edit or pack swap is not a rollback procedure. Preserve the post-upgrade copy separately if it has accepted writes. The pre-upgrade restore returns to the backup point, so use the disposable copy for qualification and require the separate promotion decision before opening the live town.

Use the installer’s dry-run and offline fixtures with explicit manifest and certificate paths. A staged successor can be tested using fixture certificates, but production eligibility requires its matching capture and cold-restore certificate. The original certificate binds only the original pinned candidate.

## Advancements boundary

Lectern ownership has separate storage. `ba2:lecterns` is the consolidated property and `ba:lectern:` is the v1 prefix. If the consolidated property exists but is malformed, fail closed, preserve its raw bytes and all legacy keys, and block operations that would overwrite it. When importing valid v1 rows, save and verify the combined property before removing only rows whose recorded ownership is verified in the replacement. Storage failure tests must preserve old ownership and make cleanup safe to retry. The whole-world backup covers both Economy and Advancements properties. [Lectern storage](/Users/lraicu/minecraft-native/1.26.60.6/codex-central-town-combined-afHoLf/server-framework/1.26.60.6/source/server-addons/compatibility/vendor/advancements/scripts/features/lectern.js:26)
