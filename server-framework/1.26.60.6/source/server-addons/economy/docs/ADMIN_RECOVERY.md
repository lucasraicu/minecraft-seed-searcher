# Central Bank Economy - Admin & Recovery Operations

## Administrative Interface
- Access: Operators only (`PlayerPermissionLevel.Operator`).
- Command: `/economy:admin`.

## Menu Actions & Operations
- **Placement & Commissioning**: Preview structural bounds, register block coordinates, and commission the bank with mandatory claim verification.
- **Maintenance Mode**:
  - Suspends all coin transactions, stall claims, and purchases.
  - An unconfigured bank starts in maintenance; commissioned bank state persists.
  - Admin bypass requires Operator status AND active maintenance mode.
- **Currency Adjustments (Give / Take)**:
  - Quantities must be exact multiples of 10 coins.
  - Adjustments automatically adjust `reserveDiamonds` to maintain `sum(available + pending) = 10 * reserveDiamonds`. Arbitrary unbacked adjustments are rejected.
- **Stall Foreclosure**:
  - Stops new listings and enters DRAINING; reassignment waits for old stock, recoveries and uncertainty to clear.
  - Unsold items remain reserved at their original assigned storage address with recovery ownership and operation IDs preserved; foreclosure does not grant the operator ownership.

## Escrow Architecture & Storage Bounds
- Storage: 60 native double chests upstairs, exactly 3 per stall and 54 slots per pair (162 per stall, 3,240 total).
- Allocation stays inside the originating stall's A/B/C domain; no shared overflow pool or fixed listing/recovery partition. Unknown physical items and unresolved journal intents block reuse.
- Public custom barrel blocks open menus and have no market inventory.
- Dedicated unit journals retain uncertain physical effects. Never reconstruct goods from a listing preview.

## Quarantine & Failure Boundaries
- Atomicity: Bedrock Script API lacks atomic cross-system transactions (player inventory, container storage, dynamic properties).
- Partial deliveries, inventory overflow, or ambiguous save states fence the transaction into **Quarantine** with a logged incident ID.
- Fenced operations require manual operator resolution. No automatic refund timers.
- Opening or viewing an item container does not constitute evidence of untouched stock.

## Disaster Recovery & Backups
- Stop the BDS process before performing backups.
- Take a full snapshot of the entire world directory (`db/`, `level.dat`, properties) and addon packages. Never backup or restore ledger properties in isolation.
- Do not attempt live hot-patching, dynamic cheat enablement, or unvalidated runtime script edits.

## Investigation tools
The admin menu exposes fenced-operation reconciliation and milestone attestations. All financial reconciliation requires maintenance, intact ledger invariants, and all 60 registered, loaded double-chest units. Record an investigation reference before any manual decision. DISMISS marks an intent failed; RESOLVE marks it committed. Neither action calculates a refund or moves items. Never use either to guess which side of a partially saved transfer persisted.

Milestones #2, #4 and #6 require verified voice linkage, sleep in the player’s own homestead beyond 200 blocks, and actual border repulsion respectively. Manual attestations request BA grants and do not prove automated integration. Reconcile pending #8 only after independently verifying that BA already recorded the first-listing achievement.

Commissioning preflights all destination blocks before construction. A crash during construction can leave a partial overlay or storage build; automatic adoption is refused. Keep maintenance on, preserve the complete stopped-world backup and incident evidence, and investigate before restoring or clearing only proven construction remnants. Do not clear containers containing stock. A core/world commissioning mismatch also stays closed.

## Blocked recovery review
Select a blocked incident in the admin quarantine review. APPROVE requires a documented external investigation, explicit confirmation that the existing loaded escrow stack is untouched and no delivery was duplicated, and successful core escrow-presence validation. Metadata alone is not proof. Approval only makes that recovery claimable; it never creates or delivers an item. REJECT additionally requires explicit acknowledgment of irreversible entitlement loss and leaves the physical stock reserved for investigation. Every decision requires maintenance, intact invariants, all 60 registered, loaded double-chest units, unchanged incident state across the form, current operator permission, and a durable pre-action audit record. Fenced operations must be investigated separately first.

For fresh-world placement, paired rollback and occupied-world migration limits, see [BANK_TEMPLATE_AND_TRANSFER.md](BANK_TEMPLATE_AND_TRANSFER.md).
