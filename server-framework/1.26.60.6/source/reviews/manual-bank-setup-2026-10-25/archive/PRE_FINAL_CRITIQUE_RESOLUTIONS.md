# Consolidated Critique Resolutions: Manual Bank Setup & Job Board

## 1. Scope Realignment & Migration Policy
- **Reusable Template Only**: Per latest user directive (`SCOPE_ADDITIONS.md`), all live-block patching, live geometry removal, and active bank migration are completely rejected. This project modifies only the derived fresh structure template (`bank-empty.mcstructure`), its Python generator pipeline, and runtime/UI feature code for future bank placements.
- **Preexisting Bank Preservation**: Existing banks are preserved untouched. Runtime layout loading inspects persisted `layoutVersion` / `sourceHash` metadata and falls back to backward-compatible legacy defaults. The new dynamic manual mode is strictly opt-in for fresh placements.
- **Entity Cleanup Scope**: The reviewer recommendation to sweep-prune all `economy:bank` tags across the volume is rejected. Blanket deletions risk destroying unrelated entities. Cleanup logic is constrained exclusively to provably owned entity identifiers with validated lineage. Preexisting banks are never touched anyway.

## 2. Monetary Invariants, Account Caps & Held Funds
- **Conservation Invariant**: Total currency strictly satisfies $\sum (\text{available} + \text{pending}) + \sum J = 10 \times \text{reserveDiamonds}$ ($C + J = 10R$) before any fees.
- **Per-Account Balance Cap**: The review error suggesting a global $C + J \le \text{cap}$ is corrected. The balance cap is strictly *per account*: $(\text{available} + \text{pending} + \text{ownHeldJobRewards}) \le \text{maxBalanceCoins}$. This ensures that every held reward has guaranteed headroom to be refunded upon job cancellation or 7-day expiry without triggering balance overflow.
- **Preserved Held Balances & Explicit Ledger Field**: Held job reward funds are tracked in a distinct explicit ledger field (`job_held_coins`). If a native delivery operation fails or is interrupted into a `HELD` state, these funds remain reserved and refundable; they are never wiped or conflated with spendable balances.
- **Total Wealth & Admin Safety**: Reviewer proposals to blindly include held job rewards in `totalWealth` are rejected. While leaderboards and profile displays must clearly audit available vs. pending vs. escrowed job balances, spendable operations (such as `adminTake`) must never consume active job escrow.

## 3. Concurrency, Locking & Journaling
- **ResourceLocker Ordering**: The suggestion to enforce an ad-hoc "job-first lock order" is rejected. The engine's existing `ResourceLocker` lexicographically sorts all requested keys (`acc:*`, `job:*`, `jobstorage:*`) before acquisition, mathematically preventing deadlocks across any set of resources.
- **Non-Atomic Native Effects**: Script API container slot writes cannot be made natively atomic with database commits. The architecture enforces two-phase intent journaling (`OPEN` $\to$ `DELIVERY_INTENT` $\to$ `COMPLETE` or `HELD`) with explicit recovery barriers and quarantine on mismatch.
- **Checksum Standards**: The claim that slot storage fingerprints use SHA-256 is corrected; existing storage components use an internal CRC/adler-style custom checksum. Verification contracts will adhere to existing container fingerprinting primitives.

## 4. Item Identity, Storage Partitioning & Geometry
- **Item Qualification**: `ItemPreview` is purely a lightweight UI summary and is not proof of exact item identity. Full fulfillment requires strict `ItemStack` component qualification against requested definitions; items with unverified dynamic state fail closed with an explicit unsupported error.
- **Dedicated Job Storage**: Exactly 1 dedicated double chest (54 slots) is assigned per poster, physically and logically isolated from the 60 stall chests in `RegisteredStorage`. Posters never share chests. Physical chest capacity is governed by native container limits; multi-chest pooling is not invented.
- **Wall Coordinates & Board Display**: Right entrance wall anchor is confirmed at $x=32$ ($y \in [1,3], z \in [20,24]$), correcting the reviewer's erroneous $x=30$ (air). All three boards (Market Listings on Left, Wealth Leaderboard on Right, Job Bounty Board on former ATM wall) use clickable wall blocks, short floating nametags (≤24 chars, 4–5 lines), and modal forms. Mobile visual QA is mandatory without fabricated render distance claims.
- **Proposed Removal Allowlist**: The ATM rear dropper at `(4,2,13)`, rear torch at `(4,1,13)`, and directional sign at `(9,3,11)` are documented as an explicit proposed removal allowlist for user approval, avoiding unvetted blanket removals.
