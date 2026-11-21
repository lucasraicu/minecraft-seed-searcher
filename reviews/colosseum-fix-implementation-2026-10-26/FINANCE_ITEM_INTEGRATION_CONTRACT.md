# Confirmed finance / auction presentation boundary

User confirmed this chat owns shared finance and teller/platform wiring. The other chat owns only `src/core/crown_rewards.ts`, `src/runtime/crown_items.ts`, `src/gameplay/crown_auction_ui.ts`, their dedicated tests and isolated reward assets/probe. Do not edit the finance-owned modules or shared mocks/runners from that chat.

## Available financial API

- `engine.openCrownAuction(now)` / `engine.getLedger().auctions` provide persisted calendar/auction data. A native operator setup flow alone calls `configureCrownCalendar`. Calendar not configured means unavailable, not a fabricated Day1.
- `engine.bidCrownAuction(accountId,auctionId,amount,requestSequence,expectedRevision,now)` is the sole bid debit/refund boundary. Snapshot the bid revision and account's next `lastAuctionBidSequence` before form waits; revalidate player/account/card/maintenance after awaits.
- Hard bidding close is21:30Chicago, no anti-sniping extension. Persisted `settlementEpochMs` is22:00. Bidding closes independently from later item claim creation. The finance scheduler alone calls `settleCrownAuction` at/after the saved settlement time.
- `engine.getLedger().auctionClaims` supplies owner-filtered persisted claims; never accept a caller-provided winner as proof.
- New `src/core/crown_claim_port.ts`: prepare and independently inspect the exact approved reward and full capacity BEFORE invoking finance. Pass `PreparedCrownDelivery` to `engine.deliverCrownClaim(accountId,claimId,prepared,now)`.
- `PreparedCrownDelivery` has `day`, observed exact `manifest` (bounded string), `hasCapacity`, `nativeQualified`, and `deliver(operationId)`. `deliver` is called once after durable intent, returns `DELIVERED`, proven `NOT_DELIVERED`, or `AMBIGUOUS`. Throw means ambiguous. Do not return `DELIVERED` from item construction alone. Read back native recipient inventory/custody and guard player incarnation. Unsupported bundles/potions remain unavailable.
- Completed claims return their original receipt without calling delivery again. Unknown/partial delivery is BLOCKED and journal-fenced; no automatic retry. Capacity loss proven before any write can return `NOT_DELIVERED`. Native qualification must be actual evidence, never a UI boolean inferred from API presence.

Export menu and item-factory functions with injected ports so presentation tests need no financial mutations. This finance chat will bind actual `platform.account`, session/card/maintenance guards, callbacks and delivery API; please do not edit shared teller/platform/index integration. No live deployment is authorized.

Canonical Treasury hold: `royal:free`; startup merges any historical `royal_treasury` hold without minting or counting funds twice. Do not maintain a second Treasury.
