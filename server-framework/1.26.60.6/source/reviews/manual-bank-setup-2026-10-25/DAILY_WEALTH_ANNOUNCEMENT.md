# Daily day-counter and richest-player announcement

User-confirmed addition to COMBINED_IMPLEMENTATION_PLAN.md: announce each new Minecraft day, including when sleep skips the night, with the day number and current richest player's coin wealth. This replaces the earlier hourly suggestion. This document specifies the feature; it does not implement it or resume the paused game implementation.

## Public message

Send one public announcement with two short lines, for example:

> Day 42 has begun!
> Alex is the richest player with 1,250 coins.

Broadcast to everyone currently online, in every dimension. Announce again on the next new day even if the same player remains richest. This is recurring chat, not a repeatedly awarded advancement, financial reward or new milestone unlock. The previously suggested milestones9–16 remain separate proposals.

Use the same authoritative ranking as the wealth wall: available coins + pending earnings + the player's still-FUNDED job rewards. Count funded jobholds once, exclude burned coins, and never describe this as immediately withdrawable money or diamonds. This request authorizes publishing the leader's total wealth; keep its component breakdown, other players' balances and permanent account IDs private.

Rank all registered accounts, including offline owners; online status controls the audience, not eligibility. Use current sanitized display names and comma-formatted integral coin totals. Compute one verified snapshot immediately before claiming/sending; never use an old cached leader if the ledger is corrupted, unavailable or its financial ranking cannot be verified. In that case retain the day line and say “Wealth rankings are temporarily unavailable.” If nobody has positive verified wealth, use “No player has a positive bank balance yet.” Do not create accounts for this notice.

Ties must be described honestly: “Alex and Steve are tied for richest with 1,250 coins each.” Bound the line to at most three names, followed by “and N others” when needed; use stable account-ID ordering internally without exposing IDs. Use singular “coin” for1. Names and amounts are text/RawMessage fields, never interpolated commands.

## Day number and trigger

- Use the Overworld world-day transition, not a real-world hourly timer, bed interaction, player login or local Nether/End lighting. Natural dawn and a successful sleep skip both produce one new-day opportunity. Merely entering/leaving a bed does not.
- Display one-based world age: `displayDay = world.getDay() + 1`. Pinned installed declarations describe getDay as world time divided by ticks per day, with a new world at0. Do not reset an established world's counter to Day1 when installing the feature.
- Qualify the exact pinned-runtime day/time behavior with natural progression and the existing25% sleep rule. A single bounded scheduler observes the authoritative day ID and actual dawn transition; it does not depend on counting bed users itself. Polling may be once per20ticks; it must not scan inventories or chests.
- On first enable or reload, establish the current day as the baseline and wait for the next observed new day. Do not announce immediately because a player joined or scripts reloaded. Restore prior claim state so a reload near dawn cannot repeat a sent notice.
- No catch-up flood: if no players are online, skip that day's message; joining later does not replay it. Time jumps forward produce at most the current eligible dawn notice, never one message for every skipped day. Time moved backwards does not replay previously attempted days; retain a high-water mark. Expose any administrative reset procedure explicitly rather than silently resetting deduplication.
- Paused daylight or a server that remains on the same Minecraft day produces no further notice. Sleeping may make real-world intervals shorter. No parallel hourly announcement remains active.

## Persistence, safety and ownership

Owner A defines a small versioned nonmonetary checkpoint/port; D implements a proposed `src/gameplay/daily_wealth_announcements.ts` and its discovered gameplay tests; E wires startup once in `src/main.ts`. A supplies the verified ranking snapshot and distinct ranked/spendable/circulating definitions. These are existing owners, not overlapping assignments or Codex feature glue. Expand exact helper/test paths and command grants before dispatch.

Keep last observed/attempted world-day IDs and initialization identity in a bounded checksummed checkpoint, scoped to this world. A dedicated world-property checkpoint may be used through the storage port: it is cosmetic state, does not change ledger balances, and must not force full-ledger saves every tick. No idle writes or offline announcement backlog. Validate before use; malformed data fails closed without resetting deduplication or corrupting the financial ledger.

Before broadcasting, durably claim the day as ATTEMPTED and verify read-back. Send both lines in one chat call. A failed claim sends nothing; an attempted send is never automatically retried, including exception/restart ambiguity. A rare crash can lose the notice. As with sale announcements, read-back is not a disk-flush acknowledgement: rollback or a hard crash that loses the underlying world save can lose the claim too. Do not promise exactly-once client receipt or duplicate prevention across lost/rolled-back saves. Cosmetic failure cannot freeze or reverse a financial transaction.

## Acceptance

Verify on mocks and disposable pinned BDS: world day41 displays Day42; natural dawn; successful sleep skip; failed/cancelled sleep; multiple sleepers; unchanged winner on successive days; changed winner; offline richest account; ties; zero balances; unhealthy ranking; different player dimensions; repeated polling; reload/crash before/after claim/send; malformed checkpoint; empty-server days and later join; frozen time; forward/backward time changes; and no old-day replay. Validate names/amount formatting and both lines on mobile. Tests must prove no balance mutation, inventory/container scans or duplicate scheduler registration. No such feature tests have been run during this documentation task.
