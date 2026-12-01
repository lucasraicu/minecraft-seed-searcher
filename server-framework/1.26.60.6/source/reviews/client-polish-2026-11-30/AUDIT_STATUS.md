# Verified audit brief · device candidate

| Item | Status in this candidate | Verification or outstanding observation |
|---|---|---|
| 1. Shelf lock | Financial actions and refreshes use a per-stall lock in `listing_shelves.ts`. Native transfers still queue for the shared physical blocks. | Runtime tests cover different stalls, same-stall exclusion, failure recovery and item conservation. Native market and shelf capture/restore passed. |
| 2. Saturday Mega Lottery | The draw uses the integer ticket index directly. | Every index for ticket counts 2 through 500 was checked. A service-level test awards the formerly unreachable ticket. |
| 3. Voice, Stalkers and Grave milestones | Economy accepts server-origin evidence between packs. Economy sends acknowledgements back to Stalkers and Grave. VCMC supplies its existing verified-link event. | Automated bridge and vendor tests passed. Trigger all three milestones with actual players on the device world. |
| 4. Combat-effect recovery | Once the native effect expires, maintenance retires its stale ownership record and the player can recover. | Restart and duration-drift regressions passed. While an ambiguous effect is still present, arena admission can remain blocked until it expires. |
| 5. Resource-pack order | The candidate explicitly lists VCMC, Stalkers and Advancements consecutively in that order. | Individual HUD and form controls have different owners. Shared title and background visibility need a rendered frame. [Control-by-control findings](RESOURCE_PACK_OVERLAPS.md) |
| 6. Maintenance typo | Only `enable` and `disable` change maintenance state. A typo returns usage. | Gameplay tests cover valid changes and preservation of state on invalid input. |
| 7. Civic sweep | The periodic search for hostile mobs runs every five ticks. Spawn and damage guards still respond immediately. | The same six zones over 200 simulated ticks made 480 entity queries, down from 2,400. |
| 8. Deployment flag | Candidate metadata records `live_deployment_approved: false`. | Packaging tests check the deployment flag. |
| 9. Expired requests | Each pass rotates through up to four requests. A failed refund is reported by request ID and other eligible refunds proceed. | A regression checks progress past blocked requests. A gateway-wide failure still stops processing. |
| 10. Grave placement | A bounded search handles occupied and unloaded blocks. If it finds no safe location, placement stays pending. | Grave compatibility tests cover occupied and unloaded space. |
| 11. Entity names | The English resource pack labels both entities “Lottery Host” and “Shelf Item Collector.” | The language entries are included in the packaged Economy resource pack. |
| 12. Storage capacity | Copying a storage registry preserves its explicit 40-bay capacity. Legacy records still use 20 bays. | A capacity round-trip regression passed. |
| 13. Land Claim item use | Removed the ineffective cancellation from the after-use callback. | Land Claim compatibility tests passed. The preview and directory are separate device-dependent follow-ups. |

The previously fixed empty-group matchmaking case is outside these 13 items. The 2v2 purse change is a separate decision. A winning teammate keeps their share after a knockout followed by a disconnect. A teammate who disconnects alive forfeits their share. Core settlement, financial replay and runtime event-order tests cover this distinction.
