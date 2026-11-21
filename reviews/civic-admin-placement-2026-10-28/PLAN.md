# Civic admin placement plan — October 28, 2026

## Objective and current evidence

The user requests Lottery Gazebo and Nether Portal Hub in the admin setting used for arena setup. The preceding arena investigation confirmed that its current menu only registers an already loaded structure. The current Town & Civic Structures menu likewise registers gazebo/Nether assets without placing them. Adding registration shortcuts alone would preserve that confusion.

Proposed outcome: `/economy:admin → Structure Placement → Arena / Lottery Gazebo / Nether Portal Hub`, with explicit **Place new** and **Register existing** actions. An operator chooses the location; this update does not automatically choose or populate world locations.

## Implementation scope and order

1. Add the shared structure selector in `src/gameplay/admin_ui.ts` and a focused `civic_placement_ui.ts`. Reuse existing registration paths in `arena_setup_ui.ts` and `civic_setup.ts`, with prefilled placement inputs after a successful placement. Preserve two-corner town setup and existing bounty/map registration.
2. Add a bounded shared placement service in `src/runtime/civic_placement.ts`, using the pinned grounded assets and generated profiles. Inputs are center X/Z, base Y and quarter-turn rotation, with the rotated minimum corner computed internally and readable per-asset placement guidance. Flat-world examples: arena/gazebo originY4, Nether hub originY3 because its first grass layer belongs at existing ground height. Rotated rectangular Nether dimensions and transforms must agree with native placement.
3. Preview exact asset, corner, rotation and footprint before confirmation. Require a valid Overworld operator, maintenance mode, no duplicate registered civic kind, no pending registration, no overlapping bank/registered civic structure, and no players inside the target volume. A containing town is permitted.
4. Check authoritative Land Claim overlap through a bounded, correlated, Server-only request/response in the existing bridge. Reject player-claim conflicts and unexpected server-claim overlaps. Recheck permission, world surface/loading and conflict evidence after confirmation. Reuse the bank-style topmost-column survey to reject occupied volume; only the Nether export's reviewed bottom terrain plane may replace matching natural surface terrain. No clearing of buildings, inventory or arbitrary blocks.
5. Place only the reviewed asset without imported entities. Verify landmarks and required fixture/entrance positions, then submit existing registration/claim acknowledgement. Arena combat configuration and its qualification gate remain separate. Report placed-but-registration-pending/rejected honestly; never report service readiness before trusted acknowledgement.
6. Persist a small placement operation record before the world write. Record placement/verification/registration results. An ambiguous/partial failure must stop automatic replay and give the operator the saved location and actionable recovery information; do not erase a whole volume or blindly place again. Existing buildings and world progress remain preserved.
7. Build paired updated packs, back up the current manual test world with a clean FIFO stop, install and verify exact archive bytes, restart, and leave it running. No structures are preplaced as part of deployment.

## Independent critique / risks resolved

Direct Codex self-review continues the existing bank/civic assignment; no new Gemini dispatch or quota workaround. The significant change is actual world placement, rather than simply exposing existing registration choices.

- Coordinates and native rotations are a correctness risk, especially the rectangular Nether hub. Test all four rotations against the actual pinned profiles and native placement contract; do not assume the arena's square transform covers it.
- Checks performed only before a confirmation become stale. Revalidate after confirmation; serialize placement operations and reject permission/maintenance/dimension changes and concurrent duplicate operations.
- Protection and placement are not one atomic API transaction. Check authoritative conflicts before writing, retain operation state, keep services pending until acknowledgement, and distinguish a successful physical placement from successful registration. A failed acknowledgement must not trigger automatic destructive rollback.
- Loaded chunks and occupied ground must fail before effects. Use bounded source-backed footprint surveys, include the full rotated footprint, and reject unloaded/uncertain cells. Do not widen a global mob/building policy.
- The Nether hub's existing grass plane requires explicit terrain handling. Limit allowed replacement to that reviewed surface plane and show its bounds in the confirmation; no general overwrite toggle is proposed.
- Do not infer a new automated native-run budget from this feature request. All prior three civic native attempts were consumed; preserve the shared budget and existing qualification flags. Current plan uses offline checks and installed/startup verification; a new disposable native experiment would need its own explicit count/time approval.

## Verification and acceptance

Meaningful offline tests cover all three menu routes; place versus registration-only behavior; negative coordinates; rotations; per-asset ground guidance; duplicate and overlapping structures; containing-town allowance and player-claim rejection; stale permission/maintenance/dimension; unloaded/occupied footprint; cancellation with zero writes; native-call failure and uncertain replay fencing; verification failure; correlated claim acknowledgement; and existing manual registration compatibility. Run strict TypeScript/gameplay checks, relevant claim-bridge tests, build/pack validation/package/archive verification. Preserve the prior financial, template and bank asset qualification evidence without claiming it certifies this new placement flow.

Acceptance: operators can choose the three requested structures, preview and place them from the menu at their chosen safe location, and continue registration without manually issuing `/structure load`. Existing registration remains available. Current placed bank, chairs, balances, storage, structures and manual town setup remain intact. Deployment is backed up and independently hash-verified. Client rendering and full arena match qualification are not inferred from menu tests.

## Resource needs and approval

Medium-complexity TypeScript/admin and claim-bridge integration, with bounded CPU-only regression checks and one backed-up manual-server pack update. No seed searches, economy-policy changes, account changes, worker dispatches or preselected world placement.

User approved: “Approve the placement plan.” Later amendment: input the structure center X/Z at its base Y instead of the minimum corner; compute the rotated minimum corner internally. Also explicitly approved ONE additional <=35-second disposable placement check under the unchanged6,257.79-second cap. The run passed all12asset/rotation cases, charged13.77seconds, cumulative5,977.23seconds; that one-run grant is consumed. No automatic live placements are authorized or performed by deployment.
