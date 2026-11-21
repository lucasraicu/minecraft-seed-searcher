# Vertex Teams package review and remaining competition choices

Inspected 2026-10-28. Read-only source review of the user-provided `Vertex Teams v1.0.2.mcaddon`; not installed, executed, modified or runtime-qualified by this task.

DECISION UPDATE2026-10-28: user subsequently confirmed “This all sounds good. I agree with ur defaults.” The product defaults below are now accepted, including conditional Vertex reuse, individual cosmetic recognition, solo teams, snapshot-member titles and the stated reward/stall settings. Review findings remain unchanged; native/integration/permission checks and parameters with no exact proposed value are not fabricated by that approval. The complete guide is the consolidated decision reference.

Archive: 35,775 bytes; SHA256 `8188f637a6f5a994135f5a206e967d37b0129bea0335679747266f01f467b81d`. It contains one behavior pack with readable JavaScript and no resource pack. Header version1.0.2; internal config logs1.0.0. Manifest requests server2.6.0 and server-ui2.0.0, minimum engine1.21.130. Actual compatibility with our target engine and other packs remains untested.

## What it provides

Players use `/teams:menu` to create/browse/manage teams. Teams have name/tag/color/description, open/application/invite-only access, owner/officer/member roles, ownership transfer, kicks/leaving/disbanding, persisted invitations/applications and private online team chat. Invitations select online players; accepting an application requires the applicant online. `/teams:admin` exposes maximum size and global home availability. Team membership does not claim land or transfer coins.

Useful source anchors inside the archive:

| File | Evidence |
| --- | --- |
| `scripts/core/config.js` | Default20members, homes enabled, friendly fire off by default; three join modes |
| `scripts/core/teams.js:83` | Creation, stable generated teamID, owner and roster |
| `scripts/core/teams.js:137` | `addMember` checks current membership/configured capacity |
| `scripts/ui/forms.js:324` | Application acceptance requires online target |
| `scripts/features/commands.js` | Menu, chat and operator commands |
| `scripts/ui/forms.js:544` | Global capacity/home configuration |

These are real existing social features, reducing the amount of roster/UI work we would otherwise build. They do not implement our competition or server combat policy.

## Differences from this server's plan

1. Set maximum size to FOUR; default is twenty. Also validate restore and existing oversized teams, rather than assuming changing a menu setting repairs them.
2. Disable shared home teleporting. `teleportToTeamHome` calls player.teleport without our combat/arena/recovery checks; separate bases and no team-home escapes are the selected direction.
3. Teams can currently change their friendly-fire setting during creation/settings. Our wilderness no-teammate-damage rule must be server-owned. Vertex's before-hurt handler has no arena-role exception, so stock teammate protection conflicts with consented teammate duels/FFA. Another listener cannot be assumed to safely undo cancellation; use a single coordinated policy or supported adapter.
4. `recordDeath` increments broad team kills from player death events without region, arena, peace, hourly victim credit, week or farming classification. Never use it as the authoritative Wilderness Crown metric. It also does not implement personal eligible kill/streak coupling.
5. The built-in leaderboard sorts by MEMBER COUNT first, then generic kills. It is neither our weekly kill ranking nor our current-wealth ranking. Replace its competitive presentation or clearly separate it from official standings.
6. No wealth aggregation, Saturday snapshot, crown prize, fixed winner roster, respawn shield, repeat-victim limiter, bounty integration or Treasury funding exists in this package.
7. No overhead `nameTag` writes, cosmetic crown rendering or skin changes were found. Team labels in menus/chat do not imply an above-character title is already implemented. Existing economy code writes WANTED/base nameTags, so add one composed identity renderer instead of competing update loops.
8. No cross-addon script-event/export bridge was found. Internal JavaScript module exports are not a demonstrated API for another installed behavior pack. Integration needs an explicit roster/account bridge or appropriately supported integration; do not copy dynamic properties and maintain two drifting rosters.
9. Membership matches by playerID OR normalized name; reconcile that with our authenticated account identities, offline members and name changes before financial awards. Persisted storage falls back to initial state on load errors and writes multiple chunks without generation/commit recovery; do not interpret a failed/corrupt load as genuine disbanding or a valid new winner roster. Freeze competition on uncertain roster state.
10. The manifest and publisher mark it All Rights Reserved. Readable source does not establish permission to redistribute an adapted pack. Check author-supported integration/permission before choosing a modified Vertex distribution. If a suitable integration cannot be supported, build the narrow social roster ourselves without copying restricted code.

Publisher source: [Vertex Teams on CurseForge](https://www.curseforge.com/minecraft-bedrock/scripts/vertex-teams). Findings above are independently based on the supplied archive, not installation claims from the listing.

## Accepted integration direction and player flow

Use ONE authoritative roster, optionally supplied by Vertex if the bridge/compatibility/permission checks pass. Our addon consumes versioned roster identities and owns competition, wealth, all eligible-death receipts, funding, arena overrides and cosmetic composition. Approved membership changes must check combat/hunts/arena and any selected competitive roster rules before they take effect; detecting a forbidden change only after Vertex applies it is not a sufficient prevention design.

Player opens Teams, creates or browses a team, applies or accepts an invite, and joins only if under four and eligible. Leaders manage membership; nobody gains base/storage/bank access. Team menu shows roster/chat plus authoritative standings and applicable cooldowns. Initial recruitment uses invitations/applications as accepted by the user; open-join is not the launch default.

This is a conditional recommendation to reuse the social UI, not an approval to install the unchanged pack or a claim that it is already compatible. A supported shared policy matters more than merely activating another addon.

## Team prizes versus individual recognition

Existing selected weekly tangible awards are TEAM awards: current-wealth champion and eligible-weekly-kill champion each receive one category prize. One cache is divided among the team, not copied for every member. Individuals already have personal wilderness streak/power progression and the selected funded Rampage/Ascension outcomes, plus the separate ranked arena ELO system. No extra individual weekly wealth/kill cash or cache was selected.

USER ACCEPTED individual weekly recognition, including independents: Top Merchant from the same current-wealth metric at Saturday cutoff, and Top Hunter from that week's credited wilderness kills. These are temporary titles/leaderboard records, not additional cash/material payouts. Individual eligible kills use the same authoritative classification and team/victim cap, not Vertex's generic kills or the current personal streak. Do not sum wealth earned during the week to rank current personal wealth.

USER ACCEPTED above-character plain text team tag plus at most one chosen earned title, with all achievements visible in profile/standings. Example `[EMBER] Alex` with `Wilderness Champion` on a restrained second line if native rendering supports it. Compose with WANTED/respawn/safety labels; mandatory combat information takes priority. Use civic winner boards and a trophy/banner presentation too. No automatic player-skin replacement or new armor entitlement is added; do not promise custom cape/badge glyphs without resource/client work.

USER ACCEPTED title recipients: authenticated members in the winning Saturday snapshot keep that week's earned team recognition until the next cutoff; a later recruit does not inherit the old award. Team prize receipt/recipient remains separately recorded. No new team-prize copy or old-team property access follows from holding a title.

## Accepted defaults and exact parameters still to assign

| Choice | User-accepted default / remaining exact parameter |
| --- | --- |
| Wealth team prize | Merchant title/banner plus50%of actual market tax rebated for the following week,20coins TEAM cap; no sales means no rebate |
| Wilderness cache completion | Replace auction-overlapping pearls with16cobwebs; four ordinary3minuteSwiftnessI and four ordinary3minuteFireResistance potions; exact native metadata must be qualified |
| Individual weekly rewards | Temporary Top Merchant/Top Hunter labels and history only; no new recurring cash/cache |
| Title presentation/recipients | Team tag + one selected title; profile lists all; snapshot members earn title for week, new recruits do not inherit it |
| Team integration | Reuse Vertex socials only if a supported single-roster bridge and unified combat policy pass; otherwise native custom roster |
| Solo competitive eligibility | Allow one-person teams to compete; unaffiliated players still receive individual standings/recognition. This supersedes the earlier unselected two-member minimum proposal |
| Recruitment/roster fairness | Invite/applications initially;24hour switch cooldown; no changes during combat/arena/conflicting hunts; at most four distinct weekly kill scorers. Closing-window restrictions still need selection |
| Weekly boundaries/ties | Sunday00:00–Saturday22:00Chicago; no champion at zero kills; publish one fixed category budget for ties, avoid unlimited duplicate prizes. Wealth tie and physical indivisible items need explicit handling |
| Prize claim | Record one team entitlement, allow named recipient/leader collection with delivery/recovery logs; choose deadline and treatment of disbanded teams/missing leaders |
| Bounty/safety | No bounty override of claims; keep two-session expiry; during21:45hunt pause ordinary eligible deaths reset streaks/terminate civic survival, private bounty persists and no paused claim pays. Needs explicit approval/testing |
| Ascension/private survival interaction | Retain documented early sweep; no uncompleted survival double payment; finalize existing private-contribution survivor share/forfeiture |
| Treasury operations | Staff reserve identity, actual stock, reserve triggers/targets/caps and alerts; approved diamond backing/noncash-new-cycle fallback unchanged |
| Storefront details | Above-shelf owner label;60second optional rotation with bounded sample pool; twenty-slot same-listing per-checkout quantity discounts; explicit pack component/stock limits |

The30second shield, rolling team/victim credit hour, four-member maximum,25/50/100reward amounts, separate arena stats, ten-slot rotation, twenty-slot packs/discounts, visible locked menu entries and separate buyer detail screens remain selected. All explicit default settings in this table are accepted; where it says choose/exact handling, no new value has been invented. The complete guide's section19lists those remaining parameters. Do not reopen settled defaults as undecided. Product-default acceptance does not itself authorize significant implementation, native experiments or deployment.
