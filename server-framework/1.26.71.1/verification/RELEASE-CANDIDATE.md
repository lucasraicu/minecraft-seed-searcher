# Central Town 1.26.71.1 · device acceptance

**Ready for supervised phone and iPad testing. Production approval remains open.** Use [plain](../packages/rc-plain/) first and [heads](../packages/rc-heads/) second. Use private stopped instances for testing. The links point to the pack overlays. Follow the [device checklist](../deployment/DEVICE-CHECKLIST.md) and [recovery guide](../deployment/RELEASE.md).

These builds supersede the temporary zipB candidates. The [Phase 5 report](RESULTS.md) and Build 58 archive remain intact. The new [package verifier](../runtime/rc_check.py) reconciles local receipts against the [archive checksums](../packages/device-rc/SHA256SUMS).

| Variant | Size in bytes | Behavior / resource packs | Verified files | SHA-256 |
|---|---:|---:|---:|---|
| [Plain](../packages/device-rc/Central-Town-1.26.71.1-plain.zip) | 4,647,532 | 6 / 8 | 865 | `0e7f9b52516f20846670a9ff639851ae8d0c6da4eb2744cbebcfc12110cec309` |
| [Heads](../packages/device-rc/Central-Town-1.26.71.1-heads.zip) | 4,660,974 | 7 / 9 | 887 | `1f10c34666a86ae7da29bac25dc12297a4ba6279f80710e96e524f20d732c844` |

## Archive and recovery evidence

Each cell links to a run on an independently extracted ZIP. Runs used network-isolated Linux servers on this Mac. Each converted Endstone test finished with a third boot on stock against the same save. Snapshot readers ran separately on stopped clones.

| Variant | Fresh stock | Fresh Endstone | Converted stock | Converted Endstone → stock |
|---|---|---|---|---|
| Plain | [2/2](accept1plainfreshstock.json) | [2/2](accept1plainfreshendstone.json) | [2/2](accept1plainconvertedstock.json) | [3/3](accept1plainconvertedendstone.json) |
| Heads | [2/2](accept1headsfreshstock.json) | [2/2](accept1headsfreshendstone.json) | [2/2](accept1headsconvertedstock.json) | [3/3](accept1headsconvertedendstone.json) |

- All 18 starts passed the binary, activation, pack order and health checks. Zero monitored block or item warnings, ledger discrepancies or quarantined entries. Both engines used identical BDS executable bytes. Fresh worlds started healthy in maintenance. The sanitized converted worlds were commissioned.
- All 10 converted snapshots exactly matched the [contemporary Build 58 ledger](ledger_control22.json). An auction deadline passed during the work. Against the earlier [reference](ledger_restore58.json), only generation (212 → 210) and the auction count (5 → 4) changed. The new reference came from [stock Build 58](ledger_control22_source.json) and was confirmed twice on an [independent restore](drLateRestore.json). First startup reported 451 coins, followed by 501 after settlement on both old and new servers. The settled fixture contains five accounts and 134 reserve diamonds. This is a comparison of the recorded ledger fields on a sanitized save.
- The independent Build 58 restore took 2.40 seconds to prepare and 21.13 seconds for its first complete boot, checks and clean stop, followed by 15.80 seconds on restart. These measurements exclude client login, restoration of a large played world and separate snapshot reads. Updated clients use stock **1.26.71.1** as their first fallback.
- The same private inputs produced byte-identical trees and ZIPs in the working copy, project folder and a new isolated rebuild. The [rebuild script](../runtime/rc_rebuild.sh) starts with no RC outputs. A public checkout lacks private inputs.

## Gameplay reconciliation

| Area | Result and remaining boundary |
|---|---|
| Gravestones 1.0.2 | The [perimeter scan](acceptPerimeter.json) found 20 grass columns. [Concrete](drOldConcrete.json) reproduced a missing placement, and a [blocked marker](drSafeendstonepending.json) exposed stale key coordinates. The bank-only floor rules and key tracking now pass 14/14 native death and recovery sessions across stock and Endstone. Six floors per engine plus a blocked spot reopening. Each verified seven diamonds, one enchanted sword, a retained key, outsider denial, full inventory and duplicate refusal. See [stock](acceptGravestockpending.json) and [Endstone](acceptGraveendstonepending.json). |
| Advancements 2.0.7 | The disconnect guard skips invalid players. Eight claim and progress capture/restore sessions passed across both builds and engines. Test the touch UI, toasts and rapid disconnects on physical clients. |
| Land Claim 4.0.2 | Retained the customized 4.0.0 implementation and bank bridge. Added an original [entity callback](../runtime/ct_claim_entry.js) using the existing permissions. Real block placements and reused-name denial passed. The [stock](acceptClaimsstock_restore.json) and [Endstone](acceptClaimsendstone_restore.json) heads tests retained a legacy 96 × 72 claim. The callback passed 288 direct decisions with live players and constructed target data. **Entity protection remains unverified on real clients.** The simulated direct [shear trial](drTrace_capture.json) allowed an outsider to shear a claimed sheep without a callback trace. The stand lacked a successful wilderness control. Neither result counts as a pass. Test every interaction on devices. |
| Portraits | The optional pair uses permanent Economy account IDs with derived lookup tags. Two synthetic portraits ship. All other accounts get the existing named vanilla trophy. Both [stock](acceptHeadstock.json) and [Endstone](acceptHeadendstone.json) passed 14 native checks each, including rename, reused name, equipment, placement and duplicate receipt denial. [Stock](acceptColdstock_cold.json) and [Endstone](acceptColdendstone_cold.json) passed cold recovery with no replay. Three data-only rebuilds and seven rejected registry mutations passed. Mining a placed portrait drops the type without the original receipt or lore. |
| Practice | [Five arena formats and a cold restore](rc-practice.json) passed on stock. The [proof checker](../runtime/rc_practice_record.py) verifies the assembled Grave script byte for byte before the test-only fixture suffix in all six sessions, the five stopped backup links, entrance, grave XP, personal spawn and safe return. This uses an instrumented arena fixture. Real touch controls remain open. |
| Economy and packaging | [Regression evidence](rc-regressions.json) includes strict typecheck, 903 core and 1,064 gameplay tests, 34 runtime suites, eight bank entries, 440 compatibility tests and eight builder regressions. Baseline packaging passed 34 Python and 23 JavaScript checks. The independent ZIP verifier passed all three self-test groups. The [plain changes](../packages/rc-plain/changes.json) and [heads changes](../packages/rc-heads/changes.json) are relative to Phase 5. |

## Open acceptance gates

- The 18 archive boots used offline settings. A separate [authenticated diagnostic](device-auth-offline.json) on a clone of the plain device instance exited with code 3 after 69.93 seconds because Minecraft services were unreachable under network isolation. The heads authenticated diagnostic did not run. Both prepared instances keep authentication on. Neither has signed in a real client. All 18 offline runs recorded the expected VCMC POST failure. Live voice, pack caching, rendering, LAN admission and shared-address throttling need devices.
- Keep Endstone 0.11.18’s 4-second throttle and packet limiter for the first test. BDS telemetry is off in the prepared instances. Endstone telemetry remains unverified. No live servers, network settings, credentials or played saves were changed.
- The [six accepted 50-bot results](NETHERNET-50.md) predate these fixes. The four historical controls have no comparable accepted result. The two heads trials do not establish a speed advantage. No new benchmark or production capacity claim accompanies these archives.
- The target still uses beta APIs. Requalify on a version change. A separate stopped-copy rehearsal on the actual played world must check legacy stack limits, custody and finances before production. The physical session and any deployment are separate decisions.
