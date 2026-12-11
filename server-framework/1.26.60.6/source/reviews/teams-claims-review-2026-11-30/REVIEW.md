# Teams, solo players, bases and rewards · review

**Date:** 2026-11-30. **Scope:** 18-pack device candidate source: Economy teams, weekly competition and hunting caches; Land Claim team bases; PvP policy. Read-only review, no code changed.
**Method:**
- Read the source.
- Ran the offline suites in a scratch copy: core 802, gameplay 679, runtime 30/30, compatibility 299, all passing.
- Cross-checked the earlier native multiplayer evidence (captures 177/178: shared bases, refusal of a third base, immediate access loss, new solo claim).

## Verdict

The rules engine is solid. Roster changes, land ownership and money are transactional, consent-checked and well tested. The weak points are **gameplay and presentation**:
- players are never told teams exist
- a few land rules can hurt a player who did nothing wrong
- the team menu has visible text bugs

None of these blocks the current device test.

## What works (verified in code and tests)

- **Roster:**
  - teams of up to 4, with exactly one owner, plus officers and members
  - unique name and tag
  - invitations or applications, accepted by an owner or officer
  - leaving needs a confirmation
  - the owner must hand over leadership before leaving
- **Change locks:**
  - roster changes are blocked during combat, arena matches and conflicting hunts
  - roster locked Saturday 21:45–midnight Chicago
  - 24-hour cooldown before joining another team
- **Former teammates:** no kill credit for each other for 24 hours after a split, so leaving can't be used to farm kills.
- **Friendly fire:** off between teammates in competitive PvP (`sameSocialTeam`).
- **Bases:**
  - solo players get 1 base, teams share 2, up to 75 × 75
  - team-base access follows the live roster, so a member who leaves or is removed loses access immediately
  - Land Claim reads the roster through a scoreboard bridge, the correct approach since packs cannot read each other's stored data
- **Land safety:**
  - a player's solo base becomes team property only with explicit consent on the join or apply screen
  - stale consent is rejected
  - a roster change is refused while that player has a base chest open
  - a team cannot disband while it still owns bases
- **Wealth and kills:** individual and team standings come from verified balances, including offline members. Weekly and all-time eligible kills are kept per player and per team.
- **Rewards:**
  - weekly Wealth and Wilderness crowns, with ties kept
  - earned titles
  - one hunting cache per winning team, which never expires and can be reassigned by the snapshot leader or an operator, with a reason

## Issues

### A. Discoverability (high gameplay impact)

1. **Nothing tells players teams exist.** The team menu only opens by typing `!teams`, `!team`, `!crowns` or `!teamcache` in chat. No teller, bank card, sign, help text or menu mentions it. Land Claim has the same problem: its menu opens by *using a plain compass or stick*, and the corner tool is a *feather*, none of which is explained in game.
   - **Recommend:**
     - add **Teams** and **Land claims** buttons to the bank card and the teller "More services" screen
     - add a `!help` that lists the chat commands
     - cover both in the planned C3 "Start here" guide
     - say in the Land Claim menu that the feather marks corners

### B. Land and membership rules (design decisions for you)

2. **A removed member loses the base they brought.** When a solo player joins, their base becomes team property. If an officer later removes them, the base stays with the team and they lose access to their own house and chests. The core test asserts this on purpose. Voluntary leaving is warned about; removal is not the player's choice.
   - **Recommend:** when a member is *removed*, return the base they brought, if they have no solo base. Keep the current rule for voluntary leaving, or offer a choice on the leave screen.
3. **Players with a house can't join a team that already has two bases.** Joining moves *all* of a player's solo bases to the team, all or nothing, and is refused if that would exceed two. The only way in is to delete their own base first.
   - **Recommend:** let a joiner keep their solo base dormant (protected, no new building rights) until the team frees a slot. Or simply explain on the refusal screen which team base to release.
4. **Any member can spend the team's base slots.** Creating a team base doesn't check role, but only owners and officers can rename or release one. A new member can use both slots on poor spots that they then can't undo.
   - **Recommend:** only owners and officers create team bases, or members create one that an officer must approve.
5. **An inactive owner locks the team.** The owner can't be replaced unless they log in and hand over leadership, and officers can't take over.
   - **Recommend:** if the owner is offline for N days (say 14), the longest-serving officer can claim leadership. Also add an operator "transfer team ownership" tool.
6. **Invitations and applications never expire, and nobody is notified.** Invited players and team officers get no message, so they only find out by opening `!teams`.
   - **Recommend:**
     - send a chat or action-bar notice on invite and on application
     - show counts on join ("You have 1 team invitation · !teams")
     - expire invitations and applications after 7 days

### C. Rewards balance (your call; working as designed)

7. **Team wealth is a sum, so full teams win.** A four-member team out-earns a pair or a solo on the Wealth crown almost automatically. Solo players can win titles (top merchant, top hunter) but never a crown or a cache.
   - **Options:** keep it as an incentive to fill a team; or show and judge per-member average wealth for the Wealth crown; or add a solo crown.
8. **The hunting cache goes to one collector and needs 19 empty slots.** One player receives everything and has to share it by hand.
   - **Recommend:** let each winning member collect their own quarter. The four-way shares were already sketched: 64 arrows, 32 beef, 1 shield, 1 Swiftness, 1 Fire Resistance and 4 cobwebs each, about 6 slots. Keep reassignment for absent members.

### D. Text and visual bugs (visible on devices now)

9. **Numbers glued to words** throughout the team menu and in other player-facing text. Examples:
   - "Team name · up to32 characters", "for24hours", "until00:00 Chicago"
   - "Needs19 empty slots", "Keep19 slots", "4 SwiftnessI", "and16 cobwebs", "last3minutes"
   - "Enter1–32 characters"

   It also appears on the **Weekly Crowns wall** ("Saturday22:00"), in the evening announcements ("results and rewards at22:00", "peace until00:00"), the stall shelf menu ("up to9listing components… every60seconds"), a storage message ("All162slots"), the Crown Auction settlement text and operator competition setup. About 30 strings in total.
   - **Recommend:** one text pass, plus a unit test that rejects digit-letter gluing in user-facing strings.
10. **The team menu isn't on the house style yet.** It has no "Area · Screen" titles and no readable status line. Members don't see who is online; the invite screen asks you to type an exact name instead of picking from online players; and the "Leave team" error for owners only appears after confirming. These are covered by C1.

### E. Code quality (minor)

11. Team name uniqueness is checked by listing all teams each time a team is created. That's fine at server scale.
12. Legacy name-owned solo claims (`name:<gamertag>`) lose their owner match if a player changes gamertag. New claims store the player id. A one-time migration to ids when the owner is next seen would close this.

## Add to this round of device testing (no code needed)

The current `CLIENT_CHECKLIST.md` has no team or team-base rows. Suggested:
- create a team, invite by name, accept on a second device; apply, then accept or decline
- both members build and open a chest in a team base; a third player is refused
- remove a member: their access ends immediately (and note what happens to a base they brought)
- leave a team: 24-hour cooldown message; the owner must hand over leadership first
- teammates can't hurt each other; the solo base limit is 1, the team limit 2
- read the team menu and Weekly Crowns wall text, and note the glued numbers (issue 9)

## User decisions, 2026-11-30

Approved and planned as Phase C6 in `reviews/client-polish-2026-11-30/PLAN.md`:
- **Issues 2 and 3 replaced:** joining a team declaims the solo house after a 24-hour grace period. During grace, the joiner may reclaim it once as a team base if a slot is free, or an owner or officer may.
- **Issue 4:** only owners and officers create or release team bases.
- **Issue 5:** senior officer takeover after 14 days (longest-serving member if there are no officers), plus an operator transfer tool.
- **Issue 6:** invitation and application notices, with 7-day expiry.

Later the same day, also approved into C6:
- issue 1 (Teams and Land Claim buttons plus `!help`)
- issue 7 (keep the team total; no average)
- issue 8 (each member collects their own quarter)
- issue 9 (text pass with a test)
- issue 12 (migrate name-owned claims)

Codex's parallel audit (`reviews/client-polish-2026-11-30/TEAMS_CLAIMS_REWARDS.md`) added four findings, all verified against source and planned in C6: stale applications, published team bases, `!crowns` missing individual awards, and silent menu dismissal on busy. Issue 10 stays with C1.

## Suggested placement in the after-device-testing plan

- **C4 (small fixes):**
  - issue 9 (text pass and test)
  - issue 6 (notices and expiry)
  - issue 4 (base creation role check)
  - the entry-point buttons from issue 1
- **C1/C3:** the team menu on the shared helper with online status and a player picker (issue 10); the "Start here" coverage from issue 1.
- **New decision batch:** issues 2, 3, 5, 7 and 8 change rules or rewards and need your choice first.
