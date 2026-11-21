# Bank and temporary arena entrance fix — 2026-10-28

User approved fixing the investigated bank/arena issues with the temporary entrance checkpoint. Bounded routine correction, no board/schematic or combat/respawn protocol redesign; direct Codex implementation and review, no workers.

## Delivered

Bank coordinate fields use a separate signed whole-number validator; money/quantities retain unsigned parsing. Registration reports each invalid field. Labels explain unrotated structure-load corner versus centroid (+16 X, +18 Z), with origin Y unchanged.

Arena registration accepts three minimum bounding-box coordinates and rotation only. It derives the checkpoint from the reviewed clear entry's supporting floor block using the same rotation transform. Confirmation and success display the interaction coordinates. Existing loaded/solid support, headroom, landmarks, empty footprint, maintenance and permission rechecks remain. Physical checkpoint readiness and Grave respawn acknowledgement remain unchanged. Arena's existing native qualification gate stays in place; this patch does not enable unqualified matches.

## Verified

Strict TypeScript and all 473 gameplay tests pass, including signed bank form submission, malformed field diagnostics, monetary rejection, and expected checkpoint coordinates for all four rotations at negative world origins. 100 Python packaging tests and 21 Node packaging tests pass. Build, validate:pack, package, verify:dist pass. Source-matched BUILD_RECEIPT records 175 inputs and four archives, including exact gameplay bytes in nested archives; no player override introduced. Economy BP/RP header/modules/cross-dependencies are 1.0.3.

Installed only economy BP/RP and world pack-list version entries in the existing flat test world. Offline backup hashes independently compared; world DB and all other world files unchanged during installation. Restarted server loads 1.0.3, reports healthy/invariant/commands and retains one zero-balance account; relay ready, no startup ERROR, private join returns HTTP200. Installed archive files match exactly; watched old-world files unchanged. See DEPLOYMENT_RECEIPT.json, BACKUP_HASHES.json and STARTUP.log.

Initial standard docker stop timed out (exit137); recovered original server and verified healthy startup. Installer corrected to use console stop with temporarily disabled restart policy, verified clean exit0 before backup/install. Final restart policy restored to unless-stopped. Future shutdowns must use the console protocol, not assume Docker SIGTERM is graceful.

## Use

Reconnect and open /economy:admin. Bank registration still takes the center: for an unrotated bank loaded at X Y Z, enter X+16, Y, Z+18. Arena registration takes the actual minimum bounding-box corner and clockwise rotation. Leave the arena footprint before registering. The confirmation identifies the entrance floor checkpoint; fighters interact with that block when prompted to accept a match. Saved arena geometry still requires a subsequent server restart to load, as before. No in-game phone/iPad form rendering or new native end-to-end match/respawn qualification claimed.

This task is complete. Broader client/audio/map/full combined release acceptance remains outstanding and is not certified by this fix.
