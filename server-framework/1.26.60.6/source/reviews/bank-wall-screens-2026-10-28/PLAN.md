# Large live bank wall displays

The user selected large dark framed screens with live summaries and tap menus. The current1-block labeled textures do not satisfy that request. This plan is for the current1.26.60.6framework, future bank templates and a backed-up update of the placed test bank.

## Design and architecture

- Market Directory occupies the left entrance wall; Wealth Rankings occupies the right; Special Requests occupies the former ATM/Tickets wall. Scale to each available wall surface, preserving doorways, teller windows/counter, storefront access and lobby walking space. Source survey confirms each entrance wall has10×6quartz cells at localx2/32,y2..7,z16..25. The formerATM6×5region contains24quartz/6air, so it needs a finer review before fixing its final size; do not fill teller openings or assume that whole plane is solid.
- Replace the three small panels with thin dark framed, multi-block screen assemblies. Keep render/click surfaces in front of the existing wall plane, with no arbitrary removal of bank architecture. Derive dimensions and orientation deterministically and bind them to the active bank template/hash/manifest.
- Use large, fixed-orientation in-world text (`TextPrimitive` supported by the currentSDK) for live content if actual engine/iPad checks confirm readable, wall-fixed behavior. Text must depth-test and stay on the intended face; no camera-facing floating leaderboard. If that native presentation fails, stop and report it before substituting traditional boards or static fake data.
- Wealth screen: top ranked player names and total wealth, plus a clear tap prompt. Market screen: active listing count and short category/item/seller/price summary. Requests screen: open request count and newest requests. Use the existing authoritative ranking/market/request services. Empty states must be readable. Full lists/search/actions remain in the existing paginated service forms after tapping.
- Register the complete actual screen click area as exact server-owned fixtures for the corresponding service. A tap anywhere on the screen opens the correct existing menu, respecting account/card/service/proximity/session checks. A copied screen block elsewhere cannot gain service access. Protection blocks demolition, extraction and operator raw editing while allowing intended interactions.
- Refresh content on relevant committed changes, coalesce/bound redraws, sanitize/truncate player/item text and limit visible rows for mobile readability. Reconcile owned text/screen objects without duplication on join/reload/runtime recreation; remove only owned stale primitives, never global shapes from other packs.

## Ordered work and owned files

1. Complete source/copy-only world geometry survey and produce preview dimensions/layout for all three walls; use current role/label choices. No financial model or team/shelf changes.
2. Implement screen geometry/texture and deterministic template changes in economy packaging assets/tools; add source-bound screen surface definitions to generated layout. Preserve all5tellers/alignedcustomerchairs/storage/stallIDs and current32-pearlauction source qualification.
3. Implement bounded live display controller and exact registered click routing/protection in runtime/gameplay/LandClaim bridge. Keep display content read-only; all transactions remain existing guarded flows.
4. Add meaningful tests for dimensions/facing/clearance, all3service summaries/empty states, bounded updates/lifecycle, every screen surface click, copied-block rejection, card/session/readiness handling and ordinary/operator protections. Build/validate/package/archive checks must bind the new template and displays.
5. With the proposed native grant below, verify real APIs/primitives and source-bound rendering state plus exact interactions/reload in disposable worlds. Request iPad observation of the new display for actual scale/orientation/readability; do not claim headless tests certify pixels.
6. Clean-stop/paired-backup current Creative world; update only reviewed screen surfaces and bank presentation hash/fixtures, preserving allrecords/stock/storage. Deploy pairedpacks, verify installedhash/startup and leave running. Future Placement Preview must produce the same screens. Unknown/changed currentgeometry must refuse migration rather than overwrite it.

## Direct critique and risks

DirectCodexself-review, no worker dispatch. Major risks are text API visual orientation/mobile readability, render/click surface mismatch, hidden obstructions at the ATM wall and stale display ownership. Resolve with full geometry review, exact fixture catalog, bounded lifecycle tests and realclient observation. Keep services responsive if a cosmetic redraw fails; never let a screen fault commit/reverse money or silently expose staff storage. A digital appearance is feasible; this does not promise an embedded web browser or arbitrary clickable text rows on wall pixels.

## Verification allowance and approval

Propose **at most2additional disposable native runs, each<=35seconds**, within the existing shared6857.79-secondceiling and retained140-secondcleanupreserve; no cap increase. Currentused6164.26. Existing migration run allowance is not reused for this new assignment. Stop after required proof passes. All retries count. Existing offline tests are reused where valid; changed components get targeted checks/build/packageverification.

Acceptance: physically wall-sized, readablelivecontent, tapanyscreenopenscorrectservice, protected/accesschecked, nofakevalues/noentityleaks, preservedbank/world/32pearls, identicalfuturetemplates, actualiPadvisualreview. Significant implementation/deployment and this separate test grant require approval underAGENTS. User approved the concept; concrete plan approval is pending.
