# Lobby capacity measurement — 2026-10-29

No live blocks changed. This study uses the actual generated bank template and current20counter/shelf positions. The user deferred the40bay decision until lobby congestion is assessed.

The existing20perimeter stalls retain the simplest open lobby. Two short back-to-back islands at localX10/11and23/24can add8or12shops without moving tellers, seats, stairs, wall panels or current storefronts. The exact candidate cells, support/three-high clearance, component sizes and template hash are saved in LOBBY_CAPACITY_20261029.json.

| Total stalls | Added islands | Front cross aisle | Rear cross aisle | Assessment |
|---|---|---|---|---|
|28|Two islands,2per side|2blocks|3blocks|Comfort-first expansion|
|32|Two islands,3per side|2blocks|2blocks|Sensible upper lobby target|
|36|Two islands,4per side|2blocks|1block|Rear passing becomes tight|
|40|Two islands,5per side|2blocks|0blocks|No rear cross aisle; not recommended without a layout change|

All tested fixture cells fit the current supported floor and three-high clearance. These arrangements retain three-block outer passing lanes and a nine-block central passing lane when one shopper occupies every counter approach. Original walking-component count is unchanged; the measured area includes preexisting isolated alcoves, so no claim of globally connected bank geometry is inferred from this local test. Door states, actual player clustering and phone/iPad label readability still need a real walkthrough.32is a design recommendation, not crowd certification.

Keep lobby count separate from storage capacity.40upstairs columns could still support32lobbyshops plus8future remote/expanded storefronts, but that extra footprint and dynamic registrar need a reviewed implementation amendment. Do not silently change fixed20validators or construct extra bays from this measurement alone.
