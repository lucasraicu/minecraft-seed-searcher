# Latest approved lottery funding and schedule — 2026-10-25

## Authority

This addendum supersedes conflicting lottery schedule, fee allocation and ticket-funding statements in both implementation plans, the paid-capacity addendum and MAP_AND_LOTTERY_HANDOFF.md. The user confirmed fractional sales-tax carry, burned ticket payments, a 100-coin next-prize funding cap, protected claims, and waiting-round carryover. Their latest instruction replaces two daily opportunities with **one 100-coin draw daily at 10 PM Chicago time**, including offline winner payment. This records approved requirements, not implemented source or deployment. The existing persistence architecture/qualification gate remains.

## Schedule and eligibility

- Use **America/Chicago** civil time, following Central daylight/standard time; never a fixed UTC offset or Minecraft day count.
- Target draw is **22:00 local time**. At **21:59**, check full 100-coin unallocated funding and at least two distinct paid accounts, atomically reserve the prize and start the existing 60-second countdown. Ticket purchases may continue until the saved closing deadline. This is one opportunity per Chicago calendar date, not an interval measured from the last payout.
- If funding or participation is insufficient at that opportunity, keep the SAME round, paid entries and funding for the next day's opportunity. Later funding/entries do not trigger an off-schedule draw. No free replacement tickets and no unfunded/reduced prize.
- Persist the consumed local schedule date, absolute deadline and round state. Restarts/time corrections cannot draw twice or reopen closed ticket sales. Recover an already committed countdown/settlement rather than creating a new round. The user confirmed: skip an unstarted opportunity missed while stopped and wait for the next nightly draw. No catch-up draw, even if funded on restart. Recover an already reserved round using its original saved deadline and entries; do not treat it as a new missed opportunity. Do not claim draws can execute while the server is stopped.
- Use verified timezone conversion support in the installed BDS runtime, including DST tests; if required timezone facilities are absent, qualify a deterministic supported conversion before source integration. Never silently schedule against the host timezone.

## Tickets and non-ticket fees

Tickets remain **5 coins each**, maximum **5 per account per round**. A purchase atomically debits available coins, increments the paid entry count and records the exact-once result, but **burns the entire payment**: delta C=-P, delta B=+P, delta L=delta J=delta R=0. Buying tickets does not fund the prize. Disclose this before confirmation. Paid entries remain valid through waiting days until their round is drawn; burning the payment does not burn the entry. No additional charge on retry.

The qualifying non-ticket revenues are the whole collected 5% stall sales tax, the 1-coin-per-diamond withdrawal fee, stall opening/listing upgrades and the Special Requests capacity upgrade. For each integer fee F and current unallocated next-prize pot Q:

```
fund = min(F, max(0, 100 - Q))
burn = F - fund
```

Serialize this calculation against every other fee, reservation and settlement. Debit the fee once, add fund to lottery pot and burn to the proper cumulative fee-burn ledger; retain C+J+L+B=10R. Example: Q=98,F=5 ->2 lottery/3 burn. **This replaces the former 50/50 sales-tax split and uncapped withdrawal/unlock allocations.** Preserve all historical burns and any existing protected lottery liabilities; never resurrect historical coins. Introduce/validate explicit ticket and other fee-burn counters rather than attributing every new burn to historical market tax. Preserve old split-bit history if present, but do not apply the old split calculation to new fees.

Fractional tax remains the existing exact per-seller carry: integer tax=floor((gross+carry)/20), nextCarry=(gross+carry)%20. Deduct whole tax coins automatically from sale earnings. No new teller debt, debt deadline or overdue penalty. Carry survives restart; four 5-coin sales from carry0 collect one tax coin in total. Only collected whole coins enter the funding/burn calculation.

The cap applies ONLY to unallocated next-prize funding, not reserved current prizes or unpaid winner claims. Reserving a funded prize frees room to fund the next draw, even while the current countdown or protected offline claim exists. Do not conflate protected liabilities with spendable pot or burn them. No automatic mid-round rescheduling. Deposits, seller net proceeds, transfers, earnings collection, job escrow/rewards/refunds and existing account balances are not new fee streams or burn targets.

## Offline payout and recovery

Persist the weighted winner and protected 100-coin claim before effects. Credit the winner's **available balance automatically**, even while offline. No teller visit, physical cash chest, online attendance or race to collect. If balance caps, storage failure or ambiguous publication prevent credit, preserve the original winner's claim separately, fence/retry safely and never reroll or pay twice. Notify privately on next login; display paid/pending status and Winners Board result. Announcement failure cannot reverse or duplicate payment. A saved winner can be paid later than10PM during recovery; do not falsely promise exact-time completion through outages.

## Required implementation checks

Owners A/D integrate the timezone/date scheduler, typed fee routing and burned paid-ticket transaction through the same unified storage gateway. Update all loaders, migrations, journal allowlists, aggregate validators, UI previews, receipts, diagnostics and independent invariant tests; no parallel save mechanism. Update the native persistence envelope and contention cases. The user confirmed that four weeks is only an estimate and operators will handle eventual closure. Add no automatic season shutdown, ticket expiry, account reset or liquidation. Preserve claims, entries and deliveries until a separately reviewed operator closure procedure. No automatic refund or reversal of permanent burns.

Test pot0/98/99/100, zero/odd/multiple fees, caps crossed by concurrent fees, ticket-only purchases leaving funding unchanged, restart/carry/claim replay, funding during countdown, frozen winner, two paid accounts and offline eligibility, account-cap deferred credit, timezone DST and UTC day crossings, repeated schedule ticks and server downtime, missed funding/participation with paid-entry carryover, late/repeated ticket inputs, private next-login notification and exact-once daily payout. Keep the prior 500-coin Central Banker threshold and three-day request expiry.

## Recovery clarifications from independent review

A committed prize reservation is not automatically cancelled on restart. Keep it reserved through interrupted countdown recovery and settle from the saved deadline; if the deadline is still in the future, retain the normal entry window, otherwise reject late entries and settle the frozen eligible snapshot. This prevents merging a cancelled100coin reservation back into a newly filled next pot. Unexpected invalid reservation/entry evidence fences the round for typed review; never burn/reallocate protected funds to enforce a cap. If legacy pot exceeds100, preserve the liability and reject ambiguous migration/admissions pending review; do not silently burn old funding.

Ticket acceptance and draw closure serialize on round state/revision/deadline. Purchase before saved deadline commits its burned payment and paid entries once; at or after deadline reject before debit. Save the final eligible snapshot and random draw evidence only after admissions close. Offline eligibility creates no special race requiring an earlier ticket cutoff. Winner claims retry through a bounded recovery pump when safe headroom is restored, including offline; login is not a prerequisite. New fee/burn counters are authoritative bounded sums integrated with the same root, not cached estimates.
