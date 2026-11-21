# Player storage columns and final optimization — approved 2026-10-25

## Authority and execution status

The user will arrange the upstairs layout as twenty player columns. Each column contains three market double chests and one separate Special Requests double chest. They approved reserving an entire column on first stall opening OR Special Requests enablement; the second service uses the same column. This supersedes independent market/job pool allocation in earlier documents. The user also requested bank-card pairing tests and an overall optimization/check/fix stage after feature implementation.

These are implementation requirements, not completed gameplay. The prior reviewed scope and prototype-first storage architecture were approved, then the user paused implementation. This documentation assignment does not resume coding workers, native experiments, deployment or live-world changes.

## Physical layout and registration

- User/operator places twenty columns: 60 market double chests plus20 job double chests, totaling80 double chests,4320 nominal slots (3240 market+1080 job). Each player column has162 market slots+54 job slots. Retain the previously approved double-chest job capacity.
- The user owns the spatial arrangement. Remove the prerequisite to design/search/prove our own upstairs packing solution before implementing this system. The earlier candidate geometry does not dictate the user's placement, and this amendment does not assert that their final layout has been inspected.
- Operator registration explicitly records column ID, its one stall ID, dimension and coordinates of all four double chests, with fixed roles market1/2/3 and job. No coordinates need to be guessed from column spacing or physical stacking. The existing setup interaction tool discovers/registers actual clicked locations.
- Retain functional safety checks: each pair really exposes54 slots, both halves resolve to the same native inventory, no unit aliases another column or role, containers are loaded/identifiable before use, and registration does not seize existing items/recovery references. Report unpaired, missing, overlapping or unavailable units clearly. These checks protect pairing/custody; they do not authorize rearranging the user's layout.
- Do not spawn, move or delete chests automatically. Upper-floor player access remains protected; normal stock operations use the existing downstairs menus. Runtime checks remain mandatory even though geometric design is user-owned.

## One column per account

1. Free card activation alone reserves no column.
2. The first confirmed **Open Stall** or **Enable Special Requests** transaction reserves one eligible unowned complete column for the account. Bind column->account and account->column together with the service state and, for stall opening, the10coin debit/lottery-or-burn allocation.
3. Opening the stall grants five listings and market-menu access to that column's three market chests. Its job chest remains reserved for the same owner but posting stays disabled until free Special Requests enablement.
4. Enabling Special Requests first grants one request slot and access through its own job-storage menu. The other three chests and associated stall remain reserved for that player; this is NOT a free stall opening, market access or listing upgrade. Later Open Stall charges10coins and activates that SAME column's stall/market storage.
5. Upgrades retain existing prices and modify capacities only:5->10 listings+10coins,10->20+20coins;1->5 requests+10coins. They do not allocate another column or change chest roles.
6. The card accesses the saved account binding; it is not a bearer ownership token. Replacement, duplicate or renamed cards, relog and restart retain the same column. Different cards cannot impersonate another owner.
7. Column allocation is the exclusive unit: no job chest or dormant market chest can be assigned to someone else. Lock account, column/stall/registry and financial publication in canonical order; revalidate on confirmation. Duplicate same/different request tokens and two-player races cannot produce two columns for one account, two owners for one column or repeated fees. Browsing does not reserve a column.
8. If the existing owner enables their second service, reuse their saved column before considering free capacity. A full twenty-column pool cannot block activation of their already-reserved second service, provided their unit is valid and other prerequisites pass. A missing/invalid assigned unit blocks with a repair message rather than silently assigning a second column.
9. At most twenty accounts can reserve columns, even if some only use free Special Requests. This is the consequence of the user's approved exclusivity rule. Buyers, request fulfillers and card-only users do not reserve columns. Do not silently add rent, eviction, inactivity reclamation or a stall-ownership requirement for free request enablement.
10. An account's column cannot return to the pool while either service, stock, funded requests, deliveries, reservations or recovery evidence still references it. Releasing a stall alone does not release an enabled job chest/column. Retain paid-tier and safe turnover rules; any future full-column release is explicit and requires proven clearance. No automatic expiry of column ownership.

## Required bank-card and column pairing tests — owners A/B/D

Use real gateways plus mocked/native container coverage, not only labels or a synthetic mapping fixture:

- Stall-first and job-first allocation; enabling the second service resolves all four expected chests on the same column and does not allocate again.
- Card activation only leaves pool unchanged; job-first does not grant free market access; later stall opening charges once; upgrades preserve the mapping.
- Two players, duplicate tokens, different stale tokens, concurrent last-column claims, restart before/after each publication and ambiguous publication fencing.
- Reconnect, display-name change, replacement card, copied/renamed card and another player's attempted stock management. Assert account identity, not text, controls access.
- Registration via either chest half, correct54slot pairing, all four distinct roles, no cross-column aliases, invalid/unloaded/replaced chest and full storage. Never use market stock to satisfy a job or job deliveries to restock a stall.
- Twenty owners consume exactly twenty columns; the21st first service is refused before charging, while an existing owner's second-service enablement still uses its reserved column. Card-only/buyer/fulfiller accounts consume none.
- Offline poster delivery, pending earnings, whole pickup/deposit capacity, partial compatible stacks, safe recovery and retained ownership through restart.
- Clear messages distinguish activation/card absence, service not enabled, all columns assigned, assigned storage unavailable, insufficient available balance, tier reached and uncertain recovery. Show assigned column/stall identifier at the teller so players can verify their mapping without exposing another player's account data.

## Final overall optimization and correction stage

After all feature waves function and initial integration passes, add a dedicated final optimization/check/fix stage before release review. This supplements existing Stage0 performance qualification: do NOT postpone the blocking storage benchmark or allow unsafe features to proceed until the end.

1. Establish a reproducible integrated baseline using the same pinned runtime, fixture sizes, hardware conditions and workload. Record full transaction p50/p95/max, server tick impact, memory growth, dynamic-property bytes/counts, native inventory/block reads, portable-item scans, scheduler work and UI/display refresh counts. Include idle, burst and extended churn/GC/restart workloads.
2. Cover the entire implemented stack: save/load/migration and changed-page/GC paths; card presence/protection/issuance; column lookup and fresh touched-container checks; stall listing/restock/sales; request posting/delivery/expiry/pickup; lottery fee cap/ticket burns/scheduling/offline payout; daily wealth; milestone retry/ACK; displays/sounds/particles; bank movement/protection; survey/package/startup behavior. Native-only/client-only limitations are reported rather than replaced with mock performance claims.
3. Fix measured bottlenecks and defects in the owning worker's paths: unnecessary serialization/scans, repeated whole-bank validation, stale-cache invalidation, idle writes, duplicate scheduler registration, unbounded loops/history/notifications, excessive cosmetic refresh and avoidable allocations. Batching/caching requires revision-based invalidation and fresh checks for containers actually touched.
4. Preserve the1tick boundary guard, identity and account headroom, monetary invariant, complete intent/final custody protocol, slot ownership, unresolved evidence, offhand protection, full-inventory retries and grave HUD behavior. Optimization is not permission to remove checks, lower protection frequency, shrink promised capacity, mint replacements or weaken tests.
5. Compare before/after under matching conditions; state actual measured improvements and unchanged/failing cases. If no benefit is established, retain correct behavior instead of making an unsupported optimization claim. Larger architectural or product changes return for review; routine safe performance fixes stay within the approved scope.
6. Re-run affected regressions and final integrated acceptance after fixes, including original p95<=25ms/max<=50ms synchronous transaction and notification<=10ms targets, zero watchdog failures, invariants/restarts/faults and bank-card pairing. Add available phone/iPad checks; other hardware remains unverified until actually tested. Prepare final artifact/hash, paired-backup/disposable-restore and rollback evidence. Live deployment remains a separate decision.

Final evidence includes benchmark conditions/results, each optimization's owning paths, meaningful regression outcomes, all deferred limitations, package verification and a clear release recommendation. Do not mark implementation complete because an optimization checklist or documentation exists.
