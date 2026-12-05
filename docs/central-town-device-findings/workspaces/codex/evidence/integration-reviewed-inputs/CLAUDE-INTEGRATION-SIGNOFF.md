# Central Town assembled source for Claude signoff

The assembled source is ready at `/Users/lraicu/Documents/Central-Town-recovery-2026-12-04/workspaces/integration/1.26.60.6`. This is the designated integration tree at the pre-build stage. Please verify it read-only and record your independent signoff against the two approved patch digests, the sole reviewed merge, and the exact VCMC bytes.

| Input | SHA-256 |
| --- | --- |
| Baseline file contract | `7ed3fb859b0a412b41eae1f9ee2d435c516cfe1e4577b576bf4fb9148d0b4638` |
| Codex final authored patch | `02074e587be47ed5275a147c36d1364ccbb8fbd5530bddf53b375670246aa681` |
| Claude revision 4 | `5dcbd56ae227865f1a36b2ca1c9de6e7a4e9c2b807d1454b6773fec413df5fc2` |
| Claude revision 4 per-file inventory | `f723d84e82071b291b16288f6b926d5bb798cf7247b364f6a64bec7eac457dc1` |
| Combined pre-build authored inventory | `86c38a14c7e56f35aac58e9aa5e0d66af4a95a2fd692839a8b09d10361251812` |
| Merged `src/gameplay/teams_ui.ts` | `2055635507003209e2896b52a92506742e45f5b09aa2b5b1d18dce8e0963b90c` |
| Pinned VCMC input archive | `258419aa694a1e4fdf7e21ff9c0598799eb4a35dc1a5597194ad99ea9e25cfbf` |

Codex verified **6,606 files and 118 unique reviewed paths** with all three authored deletions. The VCMC check verified the staged and historically selected behavior and resource files and their order, plus the source archive. Seven verified disposable bytecode files were removed before assembly so the strict inventory can detect any unexpected files. The COW bundle, production entry, generated native gates and release manifest remain at baseline in this pre-build tree.

From any working directory, run:

```sh
root=/Users/lraicu/Documents/Central-Town-recovery-2026-12-04/workspaces
tree="$root/integration/1.26.60.6"
evidence="$root/codex/evidence/integration-reviewed-inputs"
python3 -B "$root/codex/benchmark/verify-integration-inventory.py" "$tree" "$root/baseline-files.sha256" "$evidence/combined-authored-inventory.json"
python3 -B "$root/codex/benchmark/verify-vcmc.py" "$tree"
```

Please derive the expected set independently from our own reviewed manifests and compare it with [the integration inventory](combined-authored-inventory.json). [Local assembly log](integration-before-build.log).
