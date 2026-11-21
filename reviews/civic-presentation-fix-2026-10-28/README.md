# Civic presentation correction — October 28, 2026

Current admin setup is now [packs1.0.7 with center/base structure placement](../civic-admin-placement-2026-10-28/README.md). Receipts and behavior described below belong to this earlier deployment.

Economy BP/RP **1.0.6** is running in the existing `minecraft-civic-flat-test-20261028` world. Reconnect to download the updated resource pack. Connection address and port remain unchanged.

- All registered civic structures and Central Town show brief, nonblocking action-bar entry/exit messages with the shared bell pair. The bank uses its actual front-door crossings. No transition opens a form or takes a service-menu session. The coin HUD yields during these messages; newer protection warnings supersede them.
- Market Directory, Wealth Rankings and Special Requests now have readable physical panel textures in the approved wall locations. The previous panels used anonymous vanilla map-table/gold/smithing-table textures. Generated stall labels were a separate retail overlay; their added text is now cleared. Authored chair armrest signs remain.
- Bank block-break attempts show the red “You cannot destroy blocks in Central Bank” message, including for operators. Interaction access and demolition restrictions remain unchanged.
- Five customer chairs and all ten armrest signs align at **local Z=17**, which is **world Z=-11** for this bank's origin `(90,4,-28)`. Future placements use the same aligned template. Staff chairs remain at local Z=11; tellers now stand on the quartz floor at local Y=1, Z=12.5 in front of those chairs.
- Active `economy:bank_empty` template SHA256 is `66b94034a582b124c6fd75f362f86b37d46251872d95e892b387a78b9edb44e2`. The raw authoring structure and pure historical remodel proof remain preserved. Future bank Placement Preview uses the corrected template; manually loading a template still requires registration.

The existing bank received an explicit maintenance-only presentation update, accepting only the immediately preceding remodeled-template hash. It checks every chair source/destination, moves only those chairs/signs, updates the presentation binding, and refreshes the five teller stations. It refuses unknown or obstructed banks. Registration, commissioned status, storage and account balances remain preserved. No automatic replacement of arbitrary older banks was introduced.

Clean-exit, independently hash-verified paired backups exist before both the presentation update and the later arena logging update. See `DEPLOYMENT_1.0.5.json` and current `DEPLOYMENT.json`. The temporary chunk loader was removed. Live readback confirmed 15 chair/sign cells, nine vacated cells, five teller floor supports and all three wallboard cells. Current startup is healthy, one account/zero coins, maintenance preserved, relay ready, zero ERROR. All 19 installed packs/1,697 files match their intended inventories.

Verification: gameplay 486, bank 148, runtime 257, Python packaging 104 and Node packaging 21 passed. Build, pack validation, packaging and archive verification passed. Panel PNGs were visually inspected. `BUILD_RECEIPT.json` freezes 220 current source/asset inputs and four archives with exact embedded main.js bytes. No additional native campaign run was made; the earlier disposable native PASS binds version1.0.4 and does not certify current client rendering/audio. Phone/iPad HUD, sound and panel readability still need player observation.

## Arena investigation

The user reported an entrance failure at rotation0. The earlier setup catch sent the error only to the player's chat, so no last-failure coordinates/error exist in the server logs. The logs confirm the grounded43×24×43 arena asset is available. Source-backed geometry independently verifies solid stone beneath the entry. For rotation0, the automatic floor checkpoint is minimum corner **+(35,2,20)**; an origin Y=4 implies checkpoint Y=6.

Version1.0.6 now logs `[ARENA_SETUP]` failures with the attempted placement, rotation, validation stage and error; missing checkpoint messages include exact coordinates and observed block/unloaded state. A regression verifies logging with no persistence on failure. This is an observability correction, not evidence that the user's exact entrance failure has been fixed. The requested X/Y/Z or original `/structure load` command is still pending, needed for read-only comparison against the actual world. No arena was reloaded, cleared or newly commissioned; qualification gates remain closed.
