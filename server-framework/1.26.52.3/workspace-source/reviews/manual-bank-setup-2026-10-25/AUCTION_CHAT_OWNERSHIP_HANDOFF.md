# Shared integration ownership transfer

Checkpoint: 2026-10-26 22:29 UTC. Overall implementation remains incomplete.

## Boundary

The user transferred sole ownership of shared financial integration to the other
bounty/finance chat. This chat has stopped editing engine.ts, storage.ts,
ledger.ts, types.ts, cow_storage.ts, auction_calendar.ts, financial_state.ts,
financial_gateway.ts and fee_router.ts. Preserve all existing changes; no reset,
revert, overwrite, commit or push was performed. No further financial integration
will be attempted here pending an agreed boundary.

Proposed exclusive files for this chat, subject to agreement:

- Existing `src/core/crown_rewards.ts` and `tests/core/crown_rewards_test.ts`.
- New `src/runtime/crown_items.ts` and dedicated Crown item-factory tests.
- New `src/gameplay/crown_auction_ui.ts` and dedicated Auction menu tests.
- Auction-specific loot assets and an isolated native reward qualification probe.

Shared runtime/platform.ts, gameplay/index.ts, teller_ui.ts and shared test
wrappers are NOT part of that proposed exclusive boundary. The integrating chat
should wire exported modules after agreeing on the claim API. This chat will not
change financial rules, schemas, balances, fees, auction timing or settlement.

## Existing implementation contributed by this chat

- Selected A+C focused COW adapter and generated runtime: cow_storage.ts,
  cow_runtime.mjs/.d.mts, tools/qualification/selected_runtime_entry.mjs;
  storage/engine/ledger/types integration. Two durable INTENT/FINAL publications,
  legacy migration retention, cold verification, fenced uncertain transactions,
  bounded GC outside business commits. Development selection in runtime/platform.ts.
- financial_state.ts initial authoritative monetary liabilities/public holds;
  individual counters and global backing validation. The other chat subsequently
  added service-state payloads; those edits were preserved.
- Durable transfers with authenticated account IDs, two account locks, balance
  caps, revision checking, persisted nonces and restart fencing. New transfers_ui.ts.
- Bank-card activation and owner-bound inventory/offhand checks, teller activation,
  replacement pairing, stall access guard. New gameplay/bank_access.ts.
- COW withdrawal fees; delivered-sale escrow, exact tax carry, latest 20 receipts,
  independent unread totals, range-bound acknowledgement and persisted public
  announcement attempts. New sale_receipts.ts and gameplay/sale_notices.ts.
- Teller leaderboard removal and Transfer menu; card transfer/fee display updates;
  portable item pairing; gameplay installation changes and regression fixtures.
- Auction calendar/catalog and shared ledger/COW records; opening, bidding,
  same-bidder delta, outbid refund/protected refund, settlement and offline claims.
- New pure crown_rewards.ts verifies exact lot contents before delivery, including
  durability/enchantments/potion effects and physical bundle content inspection.
  This is preparation only, not an implemented native delivery or claim endpoint.

Other chat owns financial_gateway.ts, lottery_services.ts and their tests; this
chat does not claim those contributions. Git remains extensively dirty with
other unrelated work. Shared files contain contributions from both chats.

## Conflicts and incomplete work for the integrating chat

1. Auction code/tests still implement OLD 21:00 close plus up to 15-minute
   extensions and immediate post-close settlement. Replace with user-confirmed
   HARD 21:30 close and 22:00 settlement. Persisted-state migration needs care.
2. Auction settlement currently uses `royal_treasury`; financial gateway uses
   `royal:free`. Reconcile to ONE canonical treasury and prevent split balances.
3. No native auction item factory, durable physical claim delivery, teller claim
   UI, auction scheduler or operator calendar setup UI is wired. Native bundles
   and exact weakness potions remain unqualified. Do not charge players for
   unsupported rewards or automatically retry ambiguous physical deliveries.
4. Current reward preparation uses an injected adapter with observed-data checks;
   it does not prove actual Bedrock capabilities. Claim intent must be persisted
   before physical writes, with ambiguous outcomes blocked for recovery.
5. All three wall boards still need correct distinct dispatch; current registered
   terminal dispatch previously routed to leaderboard. Restocking, Special Requests,
   paid progression/columns and related milestone producers remain integration work.
6. Latest user rules supersede older fee/ticket assumptions: Daily 5 coins/ticket,
   max5/account/Chicago day,100 prize,quorum2,carry entries/funding,Saturday disabled;
   future overflow to Treasury, historical burns retained, Saturday fees Treasury;
   Mega200 Saturday with full ticket refunds on quorum failure; bounty expiry next
   21:30 Chicago; normal wear permitted on personal arena gear.

## Verification and processes

- Latest command: `python3 reviews/all-systems-execution-2026-10-25/worker_check.py core`.
  Finished exit1. Log `/tmp/crown-rewards-core.log`: **520/523 reported passing**.
  The 3 reported failures are ONE failing bounty constant assertion plus its
  enclosing suite failures: actual21 vs expected20 in bounty_engine_test.ts.
  This reflects concurrent bounty timing changes; no fix attempted by this chat.
- Auction integration: 6 cases PASS. New reward preparation: 4 cases PASS.
- Previous gameplay check:334 PASS; previous qualification-JS:157 PASS. These
  preceded the latest concurrent financial amendments and are not fresh release proof.
- Frozen measured selected-method evidence remains under
  reviews/storage-native-profiling-2026-10-26/evidence-focused-v1/.
  Worst p95=53.3ms, max56ms, development integration approved; current integrated
  engine is NOT re-benchmarked/certified at that performance.
- No profiling or test process from this chat remains running. The live server
  economy-mobile-test-20261024 was not modified/deployed/restarted by this chat.
- No completion notification: overall task incomplete; waiting for scope boundary.
