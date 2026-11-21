> QUALIFICATION REFRESH IN PROGRESS: the completion audit found missing operator checks for FFA starting positions. The source now validates all eight, including after confirmation. The previous candidate below remains historical until this review is updated with refreshed proofs and candidate hash; do not execute its installation yet. No live server change.

# Candidate1.3.0 test-world installation review

Status: prepared for user approval; no installation/restart performed. PLAN.md requires a reviewed paired deployment. Necessary disposable tests were separately authorized and have passed.

## Exact candidate and target

- Existing container: `minecraft-framework-1.26.60.6-test-20261028`, same pinned1.26.60.6 image, same connection/port19144.
- Active world: **Bank Layout Test20261029**, existing Creative world and placed bank at0,4,0. Preserve its actual blocks/inventories/accounts.
- Preserve **Civic Creative Day Test** and include both worlds in rollback. Global packs are shared; update only matching economy pack-version references in both world pack lists.
- Candidate: `RELEASE_STACK.json`, SHA256 `8f2d11a7627fbaa6994705c51e6e78700f9d8fb6b3710faf2c0f5a0db926c618`, exact19selected production pack UUIDs. Publisher Realms/World voice alternatives remain excluded exactly as in the established dedicated-server selection.
- Installed read-only snapshot: `INSTALLED_READ_ONLY_SNAPSHOT_20261029.json`, SHA256 `7c7942eee61fa10c746d9c5bfbb8a7d5255ad2e7bd3dd815ea0ba6bb3dddc6b1`. Recheck every installed/candidate hash before stop; refuse concurrent pack/control changes. No live world DB was read/copied.

## Exact pack changes

| Pack | Version | Changed files |
|---|---|---|
| 8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d | 1.2.2 → 1.3.0 | `entities/display_extractor.json`, `manifest.json`, `scripts/main.js` |
| 3a50d43c-7306-4b15-8e24-7f925e365105 | 4.0.0 → 4.0.0 | `scripts/bank-bridge.js`, `scripts/combat-policy.js`, `scripts/departure-safety.js`, `scripts/main.js`, `scripts/protection-manager.js` |
| 1c6e5d47-8a9b-4f0e-2d34-5a6b7c8d9e0a | 1.2.2 → 1.3.0 | `entity/display_extractor.entity.json`, `manifest.json`, `models/entity/economy_display_extractor.geo.json` |

The other16selected packs match byte-for-byte. Bank schematic SHA remains5485c52236f2f4f0a48471539e24ed97a400f2f7652ef1b739bffcab57eb5f84. All five waiting chairs/ten sign armrests remain; manual downstairs counter/shelf placement remains the user’s choice.

## Verified before this review

- Current all-six native feature gates TRUE, bank52qualified, auction39/40qualified.
- All-five arena46–50 and exact stopped recovery51; market53/54, loaded-nine shelf55/56, policy57/58 PASS with source/engine/staged/paired hashes.
- Full npm build/typecheck/test/validate:pack/package/verify:dist PASS:759core,28runtime suites,8bank entries,580gameplay,15competitive-proof Python tests,32Python packaging tests and21JavaScript packaging tests.
- Actual compiled19-pack capture59 PASS18.87seconds and exact paired restore60 PASS20.79seconds. No qualification overrides. Actual runtime healthy/invariant true/zero discrepancy, correct proof stamps, commands and assets, saved boot1→2.
- Disposable verified paired backup: `/Users/lucasraicu/Downloads/minecraft-all-systems-qualification-20261025/native-paired-backup-competitive-73335708af`. This is test evidence; the real target receives its own clean paired backup before installation.

## Proposed installation transaction

1. Recheck the exact candidate, installed19pack snapshot, image, control files and both existing world selections. User disconnects during the brief restart.
2. Disable automatic restart temporarily, request a normal console `stop`, require stopped exit0. Refuse a forced/unclean backup.
3. Make a unique separate paired backup of both worlds, all behavior/resource packs, config and root JSON/properties including permissions/allowlist. Verify every copied byte/hash and record original restart policy.
4. Install only the three changed pack folders from the verified candidate; update matching economy version references in existing world pack lists. Verify every candidate file, unchanged16packs and unchanged world data/blocks while stopped.
5. Restart the same container/image. Check actual startup commands/current proof stamps/healthy backing/zero discrepancy and existing world selection. Restore original restart policy. Record exact installed hashes and paired backup.
6. On an installation/startup failure, cleanly stop and restore the paired world/packs/config state before restarting the prior candidate; keep failure evidence. Never reset a world or silently drop original inventories/rights.

## Acceptance after installation

Use the authenticated operator’s setup menus to register the existing bank and Finish Bank Setup:40upstairs bays/160pairs/labels/five tellers, occupied-target refusals and protected ownership. Teller/card activation stays independent of placing all storefronts. The setup code constructs upstairs after explicit reviewed confirmation; no manual chest command editing is required.

User tests/places the desired downstairs barrels+shelves gradually within the40positions and links them to verified numbered bays. Preserve chairs/armrests while checking congestion. Real nonOP seller/buyer and phone/iPad need to verify catalog/packs/totals, raw shelf protection/rotation, exact originals, and actual multiplayer arena consent/arrows/potions/deaths/returns/gear. Register/stock the dedicated staff chest with real ordinary diamonds. Competition launch remains its separate explicit operator action after readiness checks.

Headless results cannot certify authenticated client input, iPad rendering or those user placements. `is_production_ready` remains false in package metadata while those and retained baseline release checks are pending. This proposal authorizes a controlled test-world candidate installation, not a public release or world replacement.

## Economy archive checksums

- `Central_Bank_Economy.mcaddon`: `aebbfe0a8a7eb9025f4dea8e363a7b095f3e8aba9271c2af9c6b9acc1739055a`
- `Central_Bank_Economy_BDS.zip`: `6d4b8e1e44b1598d8a2f01730984f23c672c1d694d3e2fa4ef82a0d7636eaa26`
- `build-metadata.json`: `b140c77e35d95254ae52006ce1805f87665565986a8aac56661daa7283b78c8a`
- `economy_bp.mcpack`: `373a06e1bdb6fc20d27742cf2d8a684fc925d97f02b156c35d7dcc8a2f3eb09b`
- `economy_rp.mcpack`: `b65af420f51269963e316164480b96200b56bffe01ced546e9ecc7994a5c8b3e`


## Prepared transaction verification

`install_reviewed_candidate.py` SHA256 `333ffdee58bf97a33e5592de89c23c3f5da06d3cf6f217e0727c1cdfe606c5c7` defaults to read-only preview. Actual live-hash/two-world/native-proof preflight PASS, liveModifiedfalse. `installation_transaction_test.py` independently exercised three temporary-filesystem transactions with mocked Docker: exact candidate installation preserves world data, startup failure restores the exact paired original, and a failed rollback leaves the server stopped with automatic restart disabled. All3testsPASS47.58seconds; /tmp/competitive-installation-transaction-tests-20261029.log. No simulated test writes the actual installation receipt; no real server stop/restart/write occurred. The actual installer requires the separately approved --execute action and records the user's approval evidence.
