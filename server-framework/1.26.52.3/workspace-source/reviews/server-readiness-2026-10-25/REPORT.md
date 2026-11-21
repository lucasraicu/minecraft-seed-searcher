# Existing test server refreshed and reachable

2026-10-25. User asked to check the server for latest changes, start/update if needed and provide connection details. Existing Docker container economy-mobile-test-20261024 was already running. Latest economy source bundled in memory matched the existing installed main.js exactly (SHA2567320fa2110ac9f77665f8e11ac60daaeece133671f4ce092ea74646e6cc10506). All672files from the prior9-pack deployment receipt matched; that prior deployment nevertheless lacked three current source files.

Installed current authored overlays:

- BedrockAdvancements items/advancements_book.json: mobile interaction button.
- Stalkers scripts/main.js and scripts/util.js: HUD priority notices.

Compatibility tests independently PASS Node107/Python33. Three staged files parsed/syntax-checked. Verified zero clients before interruption. Graceful FIFO stop exited0; stopped paired backup includes world, all behavior/resource packs, config, server properties, allowlist and roles. Backup: /Users/lucasraicu/Downloads/minecraft-economy-mobile-test-20261024/backup-before-readiness-refresh-20261025T080946Z . Only three declared installed files differ from that backup; roles, networking, pack identities and resource packs unchanged. No source code edits. Original scripts/releases retained in backup; no pack version bump for these behavior-only test overlays.

The advancement book file was accepted by overlay input validation but omitted by the builder's script-only output paths. Staged this exact already-authored item definition explicitly; no builder repair is claimed. Prior green book-overlay tests do not prove the builder emitted the item. Dedicated VCMC Server variant intentionally retained; it differs from the older vendor World overlay and must not be overwritten with that variant.

Restart BDS1.26.52.3 succeeds; startup has no script/content ERROR, economy healthy/invarianttrue/discrepancy0, VCMC authenticated relay synchronized. Bank remains uncommissioned and in maintenance, matching preserved state. Operator uses /economy:admin for bank setup; server/world join is available. Existing admin/menu alias-collision warnings remain; namespaced commands are available.

Connection: Minecraft Bedrock1.26.52, address ioans-imac-pro.tailf1f04e.ts.net, port443, no https:// in address. Device must have Tailscale connected to the existing private tailnet. Mac Tailscale is Running with no health warnings; Serve443 still proxies127.0.0.1:19144. HTTPS /v1/join returns200/protocol2193/version1.26.52. iPhone peer ping replied via DERP(sfo),99ms. This verifies current host/join readiness and phone reachability, not a fresh authenticated client game join or client UI/HUD behavior.

The five-feature expansion (fees, transfers, directory, receipts/restock, sale chat) is still only a reviewed plan and is not installed. No seed campaigns, new feature implementation, extra server instance, bridge changes or public hosting.

Machine-readable evidence and full startup: REFRESH_RECEIPT.json and STARTUP.log here; staging/full receipt also under /Users/lucasraicu/Downloads/minecraft-server-readiness-20261025/.
