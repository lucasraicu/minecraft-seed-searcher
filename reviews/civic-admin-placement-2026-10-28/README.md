# Admin structure placement — October 28, 2026

Current manual server: [fresh Creative/always-day test world](../civic-creative-world-2026-10-28/README.md). The prior world is preserved and stopped; the same packs1.0.7are active in the new world.

Economy BP/RP **1.0.7** and the matching Land Claim bridge are deployed to the existing `minecraft-civic-flat-test-20261028` server. Connect at the same Tailscale address/port and reconnect to refresh the packs.

## Use the menu

1. Use `/economy:admin`, enable **Maintenance Mode**, and choose **Structure Placement**.
2. Choose **Arena**, **Lottery Gazebo**, or **Nether Portal Hub**.
3. Choose **Place new** to load the saved structure and register it, or **Register existing** for a structure already in the world.
4. Enter **Center X**, **Base Y**, **Center Z**, and clockwise rotation. Base Y is the bottom layer of the structure. The minimum corner is calculated internally, including the rectangular Nether hub at 90°/270°.
5. Stand outside the proposed footprint, review the bounds, and confirm. The whole footprint must be loaded, clear, level, and free of players, animals, other entities and loose items.

| Structure | Flat-world base Y | Footprint before rotation |
|---|---|---|
| Arena |4|43×43|
| Lottery Gazebo |4|31×31|
| Nether Portal Hub |3|27×25|

The Nether hub includes its grass layer at base Y; its bottom plane may replace only existing grass/dirt. Arena and gazebo bases sit directly above the existing grass. Source assets and the current bank remodel/chairs/tellers remain unchanged by this menu update. Manual registration now uses center/base coordinates as well. Existing saved placement records remain corner-based internally; recovery forms convert them back to the visible center.

A containing Central Town boundary is permitted. Bank, other civic and player-claim overlaps are rejected. Actual Land Claim approval is requested after confirmation and correlated to the exact bounds. Operator permission, maintenance, dimension and footprint are rechecked before the native write. Placement imports blocks at 100% integrity and no entities.

Successful placement verifies actual landmarks/fixtures and waits for trusted registration acknowledgement before reporting protection ready. The arena additionally saves its derived entry/checkpoint geometry; a restart is still needed to load combat configuration, and the existing qualification gate remains closed. Gazebo lottery access uses its registered center floor fixture; bank commissioning/service rules still apply.

If placement or registration becomes uncertain, a durable per-kind operation record prevents an automatic second placement. The error includes the saved location. Use **Register existing** to recover a physically intact/repaired structure. A failed operation never clears a whole volume or blindly replaces blocks to recover. Manual repair is required if the physical placement is incomplete.

## Verification and deployment

- Gameplay 523, bank 148, runtime 257, compatibility 242 and Node packaging 21 checks passed; TypeScript/build/pack validation/package/archive verification passed.
- One explicitly approved disposable native run passed all **12 actual asset/rotation cases**. Native API placement keeps the expected minimum corner at 0°, 90°, 180° and 270° for all three assets. 13.77 seconds charged; cumulative 5,977.23 / 6,257.79 seconds. The one-run grant is consumed.
- Native-tested asset bytes match the new packages. Frozen native inputs reconcile with the archived tested packs. This proves the asset/rotation contract; it is not a real-client menu or multiplayer-arena certificate.
- `BUILD_RECEIPT.json` freezes225 current source/asset inputs, four economy archives and exact embedded main.js bytes. `LANDCLAIM_INSTALL.json` proves only `scripts/bank-bridge.js` changed in the installed Land Claim BP; its RP and other selected packs were preserved.
- Clean FIFO stop exited0. The paired backup at `backup-before-civic-admin-placement-1.0.7` independently verifies 4,391 files. World records were unchanged during installation except intended pack-list versions. All 19 selected packs / 1,697 installed files match their intended inventories. Current startup/relay are healthy, one account/zero coins, maintenance preserved, zero ERROR; private join HTTP 200.
- No new buildings were placed in the manual world by deployment. The native test used a separate disposable world. Actual phone/iPad menu presentation, sounds and full match/death/grave/reconnect acceptance remain separate client/release checks.

See `PLAN.md`, `NATIVE_RESULT.json`, `NATIVE_ROTATIONS.log`, `DEPLOYMENT.json`, `FINAL_STARTUP.log` and the suite logs for evidence. Do not rerun `deploy.py` or the consumed native grant blindly.
