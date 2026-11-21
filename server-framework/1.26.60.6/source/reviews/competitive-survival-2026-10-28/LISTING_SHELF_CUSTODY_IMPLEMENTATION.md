# Listing-backed shelf custody — execution design

This implements the already approved amendment. Direct Codex self-review; no new financial policy or separate currency engine. This document is a design/checklist, not completion or native qualification.

## Current source facts and chosen integration
- Catalog stock owns distinct `esc_` addresses per complete purchase and exact component. Basic single-item stock now uses the same catalog at every5/10/20tier, at most16complete purchases per logical listing.
- RegisteredStorage owns those addresses in the existing three market chest pairs. Its six DISPLAY buffer addresses already support native moveItem with persistent evidence.
- NativeShelfDisplays can move real marked individual items through the private hopper/shelf/extractor workspace and back, including interrupted-transfer review. No direct native shelf Container API is assumed.
- Borrow one real unit from a selected available listing component, keeping it accounted inside that complete purchase. While borrowed, its stock key rejects peek/withdraw/release/deposit/financial sale until recalled. Do not mint an independent decorative sample.
- Borrow at most3units concurrently. A ten/twenty-tier rotation pool can select up to9listing/component references, but its undisplayed originals stay in ordinary sale custody. Recall displayed units before each60second rotation, then borrow the next3available references. Five-tier retains3fixed selections. This preserves existing paid pool/rotation rights without requiring9reserved hidden addresses.

## Shared persistent evidence and safe operation order
1. Add a source-key loan record to RegisteredStorage, binding sample ID, original full fingerprint/count, remainder fingerprint/count, and original unit fingerprint. Source address stays reserved. Any incomplete loan/return fences source operations.
2. Persist shelf pending BORROW with source key, sample ID and temporary display buffer BEFORE source effects. Reserve the buffer and per-key loan intent before native writes.
3. Unit split uses target-first verified writes: write the full-fidelity original unit into the owned hidden buffer, then reduce/empty source. There is no source-first gap where the last physical unit disappears. Both source and target pre/post fingerprints are persisted. Recovery handles only exact known cases: full source/empty target=no effect; full source/exact new target=rollback that owned duplicate; reduced source/exact target=completed loan. Any other case remains held. Never reconstruct absent stock from JSON.
4. Mark this real unit with the existing reversible custody marker and use the existing qualified native shelf transport. Store sourceKey on Sample. Extend pending/reference recovery to recognize a just-borrowed original unit before marker application. Displayed source keys remain unavailable to finance.
5. Recall: drain native shelf into its saved extractor, resolve pending moves, restore exact unit metadata, and return each unit to its original stock source. Return also uses target-first verified full-source restoration before removing the owned transit unit. Persist RETURN_INTENT; exact full-source+unit cases remove only the owned duplicate on reconciliation. Never replay a returned unit. Clear loan only after verified transit removal; then clear shelf sample evidence.
6. Sale/restock/rotation share one stall coordinator and the one existing native workspace lease. Financial callbacks occur synchronously only AFTER recall's journals are READY and loan-free. Revalidate player/session/card, ownership, revision, balance and original stock after each await. Redraw from current remaining ledger stock afterward. Failed financial callbacks also redraw only real remaining stock.
7. Install an engine custody readiness gate for every stall mutation, including direct commands/admin operations. It must fail closed during borrowed/held/pending shelf custody; a UI wrapper alone is insufficient. AutomaticRestock uses the same readiness gate/coordinator before changing stock. Zero concurrency with another native workspace operation.
8. If a last unit is displayed it returns to source before an ordinary purchase, so buyer receives that original within the full exact pack. After sale, skip depleted listings, show the next available selection; no candidates means Sold out. Restock makes a listing eligible again.

## Legacy migration and UI
- Disable new independent inventory-sample deposits. Existing legacy samples remain owned and recognizable in the original version1journal.
- Return each old sample exactly once using the existing native return protocol before borrowing sale stock. Online owner with enough free inventory can migrate; full/offline owners retain safely held original custody and an explicit pending return. Preflight inventory capacity before taking the shared workspace.
- Do not silently consume old samples as sale stock or destroy them. Migration must not change ledger goods, paid tiers, ownership or purse.
- Replace Display Samples with Listing Shelf selection/availability/rotation status and a clear legacy-return action when needed. Show up to9eligible listing/component references; icons and exact variants, not arbitrary owner inventory samples.
- Relinking/closing requires all borrowed sale originals returned, all legacy samples returned or safely owned in recovery, and all related native journals resolved. Preserve original account until that is true.

## Independent acceptance still required
- Target/source failures at every split/merge/journal boundary, cold reloads, full/offline inventories, stale sessions/owners, shared workspace collisions, concurrent buyers and rotation/restock.
- Last displayed unit bought, full mixed-pack component identity, source64→63+display1→64→sale, stock exhaustion/Sold out/reselection/restock and no duplicated money/items.
- Correctness requires production-path tests plus actual native capture/restart/restore and current-source qualification; mocks alone do not prove hopper/extractor/shelf behavior. New source invalidates old shelf and market proofs.

Main self-critique: target-first writes can leave a temporary duplicate after a crash, so it must remain inaccessible behind the persistent loan fence until exact native reconciliation removes the proven duplicate. No financial callback or automatic restock may bypass that fence. Unknown, missing or modified evidence is held, never guessed. Native unit-splitting and same-variant behavior require actual capability checks before enabling this production path.
