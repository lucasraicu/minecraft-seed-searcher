# Central Bank Economy - Admin & Recovery Operations

## Administrative Interface
- Access: Operators only (`PlayerPermissionLevel.Operator`).
- Command: `/admin` (or `/economy:admin`).

## Menu Actions & Operations
- **Placement & Commissioning**: Preview structural bounds, register block coordinates, and commission the bank with mandatory claim verification.
- **Maintenance Mode**:
  - Suspends all coin transactions, stall claims, and purchases.
  - Default state on startup until explicitly commissioned.
  - Admin bypass requires Operator status AND active maintenance mode.
- **Currency Adjustments (Give / Take)**:
  - Quantities must be exact multiples of 10 coins.
  - Adjustments automatically adjust `reserveDiamonds` to maintain `sum(balances) = 10 * reserveDiamonds`. Arbitrary unbacked adjustments are rejected.
- **Stall Foreclosure**:
  - Unclaims stalls and cancels active listings.
  - Unsold items transfer to admin recovery storage barrels with original owner and operation IDs preserved.

## Escrow Architecture & Storage Bounds
- Escrow Storage: 80 barrels (27 slots each = 2,160 slots) situated in the protected vault beneath the bank.
- Allocation: Exactly 2,000 slots reserved for active market lots; 160 slots reserved for recovery storage.
- Public wall chests remain empty UI proxies; no player or market stock is stored in public chests.

## Quarantine & Failure Boundaries
- Atomicity: Bedrock Script API lacks atomic cross-system transactions (player inventory, container storage, dynamic properties).
- Partial deliveries, inventory overflow, or ambiguous save states fence the transaction into **Quarantine** with a logged incident ID.
- Fenced operations require manual operator resolution. No automatic refund timers.
- Opening or viewing an item container does not constitute evidence of untouched stock.

## Disaster Recovery & Backups
- Stop the BDS process before performing backups.
- Take a full snapshot of the entire world directory (`db/`, `level.dat`, properties) and addon packages. Never backup or restore ledger properties in isolation.
- Do not attempt live hot-patching, dynamic cheat enablement, or unvalidated runtime script edits.
