> Approved capacity update (2026-10-29): support 40 numbered upstairs bays (160 double chests: 120 Market + 40 Requests) and 40 downstairs storefront positions. Preserve the original 20 bays and their ownership, goods and paid tiers; append 20 new bays. The user places and tests the downstairs units gradually. **Keep all five waiting chairs and ten armrests.** The chair-removal layout is deferred; crowd acceptance with chairs retained remains pending. Source capacity is implemented; current-source native and client qualification is still required. Older 20-unit descriptions below document the original design and are superseded by this capacity decision.

# Protected shelf storefronts: buyer, seller and operator guide

## Current candidate changes · December 1

New weekly Wealth Crown results split a Treasury-backed share of eligible fees among winners and grant their frozen winning members a tax-free market week. Earlier saved Merchant Charters keep their capped rebate. New Wilderness Crown caches are collected as one item by a current winning team officer and placed in that team’s base by a current member. Each winning roster member adds 32 arrows, 32 cooked beef, 8 cobwebs, 2 golden apples, a shield and two ordinary three-minute potions (Swiftness and Fire Resistance). Existing loose-item cache awards retain their original terms. Crown Auction winners collect their specific auction lot at the gazebo. A seller can open a stall at the teller and choose its position. Packs have one price for all contents and new sales use base pricing. These changes are local pending native and device qualification. The dated sections below describe earlier releases and design decisions.

Prepared 2026-10-28. This is a source-informed design proposal, not an installed feature or permission to remodel the current bank. Existing economy, ownership and custody records must be preserved.

DECISION UPDATE2026-10-28: user accepts the offered defaults. Above-shelf owner labels,60second rotation, twenty-slot same-listing quantity discounts,20coin team-capped Merchant Charter,16cobweb cache replacement and ordinary3minute cache potions are now approved product decisions. This is still a design document, not installed-feature or deployment approval. The complete guide records the remaining numeric/operational parameters.

The consolidated player/operator guide, including teams, wilderness, bounty/Rampage rewards, nightly events, weekly hunting cache, economy and these stalls, is [COMPETITIVE_SURVIVAL_COMPLETE_GUIDE.md](COMPETITIVE_SURVIVAL_COMPLETE_GUIDE.md). This document retains the detailed storefront/source implementation notes.

## 1. The stall uses BOTH a shelf and a barrel

Keep the existing registered barrel as the shop counter. User-selected reference design: ONE upright barrel/shop-terminal base with ONE unpowered shelf DIRECTLY ON TOP, with the shelf front facing the center aisle. Use the same two-block stacking/orientation as the supplied image. The shelf holds three visible, seller-owned samples. Both registered blocks would open the same stall menu, with the correct buyer/owner view.

```text
           ALEX'S OUTFITTERS
     [ Arrow ][ Food ][ Potion ]   <- protected shelf: three samples
       Samples: tap to browse
              [ BARREL ]          <- existing shop counter/menu

                  | server-managed sale
                  v
       UPSTAIRS: registered stock, buffers and recovery
```

The shelf is the shop window. The barrel is the counter. Upstairs is the stockroom. The menu and authoritative item/coin records perform the sale. The buyer never opens a native barrel or shelf inventory to take goods.

Three display slots do NOT mean only three listings. Purchased tiers remain five, ten or twenty active listings. One display can represent a category; the actual catalog contains the exact sellable items, metadata, quantities and prices.

Recommend this combined layout first. A later shelf-only storefront could use the shelf as the sole menu trigger while retaining the same upstairs stock and stall ID, but removing existing barrels is a separate migration. It is not required for this improvement.

### User-selected reference layout: ten on the left, ten on the right

When entering the bank, players should see TEN barrel-and-shelf units on the left and TEN on the right. All shelf display faces point INWARD toward the center of the lobby: the left row faces right and the right row faces left, relative to entry. Each unit uses the supplied image's upright barrel, horizontal barrel bands and light shelf placed directly on top. Do not infer a shelf wood species solely from the screenshot; match the requested light finish in a preview.

```text
             toward bank services

 LEFT:10units    clear center aisle    RIGHT:10units
 [shelf] --->                          <--- [shelf]
 [barrel]                                  [barrel]

                     entrance
```

This reference SUPERSEDES the prior proposed stripped-birch backing posts, quartz plinths and separate kiosk frames. The barrel itself is the lower base; do not add supports, roofs or extra bulk merely because a shelf is present. Keep both registered blocks linked to the same shop/menu and all upstairs bindings unchanged. Only minimal placement adjustments needed for real source geometry may be proposed in the layout preview.

Existing bank footprint is33by37blocks, with20registered stalls in a mixed arrangement and18small shop signs one block above their barrels. The requested symmetric10/10arrangement therefore needs an actual mapping/migration preview; it is not the existing source layout. Shelf placement uses current sign cells at many positions, so labels require relocation/replacement. Preserve all large information panels, teller/chair access, entrance/stairs and clear customer routes. Leave intentional panel-reading access/gaps rather than blindly laying an unbroken row in front of panels. Exact spacing/coordinates and proof that all twenty fit have not yet been established; expand or adjust the plan explicitly if geometry conflicts, not by silently covering panels.

### Software owner names: above the shelf

User accepts a compact one-line owner label ABOVE the shelf, e.g. `Alex`, with the full owner/shop details available in the opened menu. Read names from the authenticated persisted stall owner/account display name, including offline owners. Refresh on claim/release/approved ownership/name changes. Unclaimed units can say `Available Stall` without exposing internal IDs.

Keep label size/readability restrained; preview adjacent labels and both rows on phone/player eye height so twenty overlapping names do not fill the view. Distance/target visibility behavior must be proven with the actual display components rather than promised from a generic nametag API. Existing code has dynamic entity-name display patterns, but per-stall owner labels are not installed yet.

A literal owner name embedded in the barrel texture would need separate dynamic rendering. The accepted above-shelf label preserves the barrel/shelf appearance in the reference and avoids another physical label block in the customer aisle. Do not silently substitute a barrel-face sign for the selected default; exact label height/visibility still needs client proof.

'Automatically synced' means shelf/barrel route to the SAME authoritative shop catalog, owner and actual listing/stock/price status. It does not mean redstone, moving items from upstairs every frame, or making a second copy of sale stock. The three samples remain separate seller-owned showcase items. Stock/status labels refresh from committed events and native sample-taking stays blocked. No live barrels, shelves, names or new rows have been placed for this proposal.

### Manual placement and one-time operator linking

The user offers to place the barrel-and-shelf units. Recommend providing the existing custom barrel-looking counter (`economy:market_stall`) as the Bank Stall Barrel, together with ordinary native shelves. Upstairs storage remains ordinary joined double chests. No individually customized shelf or special chest block is required: persistent registration associates fixture coordinates with a stable stall ID and its existing storage column. An ordinary vanilla barrel does not currently become a stall automatically; current recognition checks the registered coordinates AND expected custom block type.

Proposed operator setup: select the existing stall ID, tap its counter, tap the shelf directly above, preview the owner/storage binding, then confirm. Reject occupied/conflicting fixtures and preserve the existing owner's goods and storage assignments when relocating a counter. This counter/shelf linking interface is NEW work, not an existing available wand or menu. Owners should never have to link or choose upstairs storage themselves.

There IS already an operator storage-registration item, `economy:bank_storage_double_chest`. Despite its name, it is a linking tool: tap an already-placed ordinary double chest, then select its column and Market A/B/C or Special Requests role. It requires maintenance and validates an empty pair during initial registration. Reuse already commissioned mappings; do not empty, unlink or relink live stock to add a shelf. New shelf samples need their own custody registration, not a storage-column rebuild.

The commissioned bank currently blocks manual placement and breaking inside its bounds, including ordinary OP placement. Maintenance alone does not bypass that placement guard. User-led remodeling therefore also needs a narrowly bounded fixture-setup/renovation path before placement in that bank; do not disable general bank/claim protection. No physical placement or source implementation is authorized by this guide update.

## 2. Why normal players can use a protected storefront

Bank protection already permits registered customer services while denying ordinary container access. Current stall interaction cancels the native container opening and schedules `handleStallInteraction`, which chooses the buyer or owner menu from authenticated account ownership. A shelf extension must use that same pattern.

An ordinary buyer does NOT need OP status, bank-claim membership, a stall of their own, or an upstairs storage column. In the selected current bank runtime, they DO need an activated personal Server Card, carried anywhere in inventory or offhand, plus enough available coins for a purchase. Activation and replacement are free at the teller. The card does not itself store money or grant building permissions.

A visitor can see samples without a card. Current direct stall-menu access requires the card; the proposed shelf route preserves that rule. Free cardless catalog browsing could be a later explicit UX change, not an assumed current feature.

Simply placing an ordinary shelf in the bank TODAY does not create a shop. Current exact-fixture/claim policies do not register arbitrary shelf blocks as customer terminals. OPs may see native behavior that ordinary members cannot use. The new shelf must be registered, linked to its stall, and routed through BOTH bank and claim protection without permitting raw item swaps.

## 3. Permissions matrix

| Action | Ordinary buyer | Stall owner, without OP | Operator |
| --- | --- | --- | --- |
| See the three samples and shop label | Yes | Yes | Yes |
| Tap a registered shelf or barrel | Buyer catalog, with existing card/access rules | Their management menu | Safe menu/diagnostics appropriate to role |
| Inspect exact listing details and price | Yes | Yes | Yes |
| Confirm a purchase | Yes, if bank healthy/account eligible/funded | Through the ordinary supported purchase path | No bypass of financial custody |
| Take/swap shelf items with their hand | No | No; use Manage Display | No unpaid native swap on managed shelves |
| List, reprice or delist this seller's stock | No | Yes, their own stall through menus | Only supported audited administration, not a free native inventory edit |
| Change or retrieve display samples | No | Yes, through Manage Display | Supported inspection/recovery tools |
| Deposit this seller's restock buffer | No | Yes, through Restock | Use the supported owner/admin workflow |
| Open upstairs bank storage | No | No, ownership does not grant access | Current code permits OP interaction/inspection; manual live-stock editing is unsafe |
| Break/place storefront or storage blocks | No | No | Existing bank demolition restrictions still apply; explicit reviewed maintenance work only |
| Use team membership to access a teammate's stock | No | No | No automatic shared ownership |

Being allowed to interact means opening a service, not taking the block's inventory. Do not add every seller/buyer to the bank claim's members list to make shopping work.

## 4. Buyer walkthrough

1. Activate a Server Card for free and carry it; deposit diamonds or otherwise obtain available coins.
2. Walk through the public market. Shelf samples and seller labels help identify a shop's specialty.
3. Tap its shelf OR barrel. Native hand/hotbar/container exchange is canceled. The same seller catalog opens.
4. Inspect an active listing's real name, enchantments/durability or other supported metadata, quantity and WHOLE-LOT price. Samples do not prove exact stock or reserve it.
5. Confirm the purchase. Recheck proximity, bank/account health, price, ownership, inventory capacity and whether the lot is still available.
6. Transfer the genuine item through the existing protected custody path and credit the seller's net pending earnings. Apply normal five-percent tax with its existing rounding carry. No separate shelf surcharge is proposed.

If another buyer got there first, the menu refreshes instead of charging for missing stock. Full inventory or uncertain delivery follows the existing recovery rules; do not dump goods on the floor or blindly issue another copy. During maintenance, allow only the read-only behavior the current system supports; no sale should bypass a safety fence just because a menu is open.

No buyer can walk upstairs to collect a purchased item. The server moves it from registered custody to their inventory/recovery entitlement.

### Compact catalog and expanded listing details

USER SELECTED: separate detail screens, rather than an inline accordion. Listings begin as compact catalog summaries with organized item icons/counts/prices. A selected entry opens a focused detail form; Back returns to the same page/filter. Current `stall_ui.ts` already uses ActionFormData catalog buttons followed by a MessageFormData confirmation, but every catalog icon is currently a generic chest and no pack UI exists. The selected flow refines that pattern; it is not a shipped visual result.

Recommend an initial maximum of FIVE listings per catalog page, tuned after phone/iPad checks. Each entry gets one representative real item icon, a short readable listing name and a second line with quantity or pack component-type count and WHOLE-lot/pack price. Example: `Hunting Pack` / `3 item types · 20 coins per pack`; `Arrows` / `64 arrows · 8 coins total`. All prices illustrative. Use separate Previous/Next controls and a short page indicator; stable selection uses authoritative listing IDs/revisions, never a changing row index across an await. Do not show all twenty expanded descriptions, stock buffers, enchantment paragraphs, discounts and owner controls in the buyer catalog.

The detail view shows the full listing/pack name, then one clearly labeled row per actual component with its resource-pack item icon, name and PER-PACK quantity, followed by complete pack availability, selected purchase quantity and final payable total. ActionFormData supports one icon per button; one component per button is a compatible way to provide the requested icons, with selecting a component opening exact metadata details where relevant. No arbitrary icon grid, inline accordion, right-aligned price column or multiple independent icons inside a single native button is promised. Avoid repeated generic chest icons; use a tested type-to-texture resolver with a readable named fallback for unsupported custom textures. Names/counts must remain understandable without icons or color. Exact variants/potion effects/enchantments/durability cannot be inferred from the icon alone.

Suggested example flow (wireframe, not a native screenshot):

```text
Alex's Trail Supplies                     Page 1/4
[arrow icon] Hunting Pack
             3 item types · 20 coins per pack
[stone icon] Stone
             64 stone · 4 coins total
[Previous] [Next] [Close]

                 tap Hunting Pack

Hunting Pack — Contents per pack
[arrow icon]  Arrows ×64
[beef icon]   Cooked Beef ×16
[shield icon] Shield ×1
3 complete packs available
[Quantity: 1 pack — Change]
Total: 20 coins
[Continue to confirmation] [Back to listings]
```

Native forms control layout; the wireframe's spacing is conceptual. Quantity changes open a focused supported selection form, not an unqualified embedded stepper. Show optional discount tiers under a separate `Quantity offers` control so the full discount table does not crowd every listing. After choosing two packs, show the multiplied contents (128 arrows/32 beef/2 shields),38coin total and2coin saving. Never show the per-pack components as the full two-pack delivery. The final explicit confirmation must include every component/quantity, selected pack count, total, current balance and resulting balance; its confirm button states the charged total. Tapping a catalog row or item-details row never buys anything. Do not bury purchase-critical item properties behind optional lore; long flavor text can use a secondary detail screen.

Keep owner management separate; the owner's `Preview customer view` stays read-only. Buyers may inspect listing details even when funds are insufficient; mark purchase unavailable and give the actual reason. Empty/sold-out states, stale or changed offers, insufficient stock/space, unsupported metadata, maintenance and recovery must explain the next action without losing safe catalog navigation. Never treat a still-open menu as a stock reservation. Revalidate price/discount/components/stock/access before purchase, and refresh instead of silently accepting a changed offer.

Acceptance for future implementation: test one/five/ten/twenty listings, packs beyond three components, long/custom item names, exact potion/enchanted variants, missing textures, quantity offers, sold-out/stale listings and affordable/unaffordable states. Inspect actual phone/iPad layouts with large UI/text settings and controller navigation; no clipped counts/prices, ambiguous totals, overlapping labels or purchase on browsing. A true inline expandable UI or custom multi-icon grid would require a separately scoped resource-pack/client UI design and compatibility qualification. No source/client code, native run or UI verification is performed by this design update. Reference: [Microsoft ActionFormData API](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server-ui/actionformdata?view=minecraft-bedrock-stable).

## 5. Seller walkthrough

1. Activate a card, then use Teller -> Server Card Services to open a stall and allocate the appropriate storage column. Existing prices remain ten coins for five listings, another ten for ten, another twenty for twenty.
2. Carry goods to the stall and use List Item. Select the real stack, quantity and whole-lot price. The server moves the offered goods into registered upstairs custody; the barrel is not a chest to fill manually.
3. Use the proposed Manage Display option to deposit up to three samples from your actual inventory. Deposit one item per sample by default; show the return/custody terms before confirmation.
4. Set the shop name and sample choices. The sign says samples/showcase; customers see exact offers in the catalog. A sample is not automatically purchasable or a guarantee that an identical listing is active.
5. Use Restock to create a template from a real listing. Deposit matching stock through that menu. Existing restock preserves the exact item identity, bundle quantity and seller-set price; special items need their existing individual approval.
6. Collect pending sales earnings through the teller when needed for spending. Read-only balance/rank visibility remains unchanged.

Display samples cost the seller real items in custody, not a new coin fee. They are still owned and returnable. A rare item with no spare copy can be sold with its exact menu preview without being put on display; do not mint a second rare item as a decorative copy.

Display samples are separate from active listings and restock buffers. Changing a sample does not reprice a listing, create free stock or consume a request chest. A later system showing actual listed stock in the shelf would need a different, qualified multi-location escrow design.

### Owner stall menu and display selection

Current owner interaction already provides active listings/reprice/delist, new lots, rename, capacity-upgrade routing, closure/returns and automatic-restock controls when enabled. Extend that authenticated owner menu rather than introducing a separate owner tool or granting OP access. The owner taps either registered fixture to manage; another player gets the buyer catalog. Team membership alone grants no management rights.

Proposed additional controls:

```text
Manage Display
  Left sample    -> deposit / replace / retrieve
  Center sample  -> deposit / replace / retrieve
  Right sample   -> deposit / replace / retrieve
  Display mode   -> Pinned three / Rotation (requires 10+ listing slots)
  Preview customer view (read-only)
```

Select samples from the owner's real inventory and confirm each deposit. The owner chooses the order and can leave slots empty. Replacing/removing a sample returns the original through the observed recovery path before accepting another; no direct native shelf swapping. Display settings survive logout/restart and are rechecked against current ownership when submitted. Existing shop-name controls remain the source for shared labels; sample selection does not set sale prices.

One vanilla shelf has three simultaneous display slots, not a fourth hidden display face. More visible items at once requires more shelves and changes the chosen two-block design. The full five/ten/twenty-listing catalog remains available regardless of the three samples. Official mechanic reference: [Minecraft Copper Age](https://www.minecraft.net/en-us/updates/copper-age-drop).

USER SELECTED: automatic shelf rotation unlocks only after upgrading to TEN listing slots and remains available at TWENTY. Five-slot shops use owner-selected pinned samples only. Gate both the owner-menu option and server-side configuration/execution by the authoritative stall tier; changing a client menu cannot bypass it. Optional rotation uses an owner-approved sample pool and the accepted sixty-second interval. Pin-two/rotate-third remains a possible later mode outside committed launch scope. The owner must supply each real sample in that pool. Unshown samples require separately qualified owner-tracked display custody and crash-safe moves into/out of the visible slots. Do not clone listed stock, borrow goods from another owner or use Special Requests storage as a display overflow. Sell-out status must remain accurate independently of a sample, and a sample is never an automatic purchase entitlement. This is selected product behavior, not an installed or natively qualified rotation feature. Implementing a pinned-only first stage must not imply the paid rotation feature is available before it works.

### Upgrade features: rotation and pack listings

| Listing tier | Price | Display/management benefit |
| --- | --- | --- |
| Five | Ten coins to open | Three manually selected samples; existing listing/restock management |
| Ten | Another ten coins | Unlock optional automatic shelf rotation |
| Twenty | Another twenty coins | Keep rotation; unlock mixed-item pack listings and quantity-discount controls |

The user's ten-slot rotation requirement does not move existing automatic stock restocking behind a higher-tier gate. Restocking replenishes sale listings from supplied reserves; display rotation changes the samples shown. They are separate features.

User selects the mixed-item pack direction in place of the earlier presets proposal and explicitly removes the detailed sales dashboard. Do not include either presets or the advanced dashboard as planned twenty-slot benefits. A pack is one catalog listing containing multiple genuine item components for one whole-pack price; it occupies one listing slot. No physical Minecraft bundle, shulker box or custom pack item is required. The owner selects eligible real inventory items/quantities, previews all components and total price, then confirms their custody deposit. Existing permitted-item and metadata rules still apply. The buyer receives the constituent loose items, not a newly minted container; any actual container contents need separate existing support and must not be assumed.

Example catalog entry: `Hunting Pack — 20 coins`, with a representative icon and short summary. Its detail view lists `64 arrows`, `16 cooked beef`, `1 plain shield`, exact supported metadata, available complete packs and the final total before confirmation. Do not promise multiple independently rendered icons inside one native button; a named entry plus full contents in the detail view is sufficient. Shelf displays can show three real samples representing a featured pack, with a clear pack label/menu link, but do not become a physical pack or hide a fourth component. The menu must disclose every component even when there are more than three; sample custody remains separate and the buyer cannot take those samples.

Pack stock/restocking requires complete component sets: for three example packs, supply192arrows,48beef and3shields in sale/buffer custody, plus any separately supplied display samples. Missing one component means no additional complete pack is available. Source implementation must qualify multi-component reservation/delivery/recovery and concurrent buyers; no partial charge or intentionally incomplete sale. Require sufficient inventory space for the complete purchase. A failure after native delivery begins must enter observed persistent recovery, not blindly retry and duplicate an already-delivered component. Current single-lot auto-restock must not be represented as already supporting pack stock or multi-pack checkout.

USER ACCEPTED: quantity-discount configuration unlocks at TWENTYslots and applies to the same exact listing/version within one purchase, whether a mixed-item pack or an ordinary single-item lot: e.g. one Hunting Pack20coins, two38TOTAL, three54TOTAL. The owner configures optional integer-coin quantity tiers, with monotonic valid totals, and the menu displays contents multiplied by quantity, total, saving versus the base price and sufficient complete stock before confirmation. Do not silently enable a discount. No cross-pack, cross-listing, cross-shop, historical-purchase accumulation or discount stacking at launch; mix-and-match promotions would be a separate future selection. Maximum discount-tier count and quantities still need exact bounds. Normal seller sales tax applies to the final actual charged total through existing rounding rules, not a fictional undiscounted sum. Revalidate offer revision, discount, owner, stock and funding before committing. No extra cash subsidy or fee exemption is added.

### Visible locked owner-menu features — selected behavior

USER SELECTED: tier-restricted features remain visible in the owner menu before purchase. Use plain text states, e.g. `LOCKED: Shelf Rotation — requires 10 slots` and `LOCKED: Pack Listings — requires 20 slots`. Do not rely on color or a padlock glyph alone. Available features show their current setting. Selecting a locked entry opens a short explanation, current tier, required tier, remaining upgrade costs and an Upgrade/Back route; selecting the feature never purchases an upgrade immediately. Preserve existing teller-based capacity purchasing and normal confirmed payment handling.

From five slots, reaching ten costs another ten coins; reaching twenty requires that ten-coin step plus the twenty-coin step, thirty more in total. From ten to twenty costs twenty. Show these differences explicitly rather than advertising a twenty-coin total for a five-slot owner. Keep server-side tier/ownership/proximity checks at configuration and execution, revalidate after a stale form, and do not trust a client-visible unlock. Basic shopping and stock recovery remain usable regardless of tier. A feature not yet implemented/qualified must say Planned/Unavailable, not suggest that paying today will activate it.

### Additional stall ideas — recommendations, not selected features

- ALL tiers: an owner sales history showing item/quantity, committed sale time, gross price, actual tax and net earnings; low-stock/sold-out notices with owner-controlled delivery/rate limits. Existing restocking and sample management remain available. Do not claim existing lifetime-sales totals are a detailed transaction history.
- TEN+ slots: category labels and one owner-selected featured listing at the top of that shop's own catalog, alongside the selected rotation unlock. No preferred placement in the shared bank directory or automatic price manipulation.
- TWENTY slots: mixed-item pack listings and optional same-listing/version per-checkout quantity-discount configuration are selected. Detailed sales dashboard removed at user request; presets superseded.
- Shared buyer service, all shops: a searchable bank directory with item/shop filters and favorites. Optional restock notifications require buyer opt-in and bounded alerts; do not reserve goods, guarantee availability or reveal seller stock balances. Buyers still confirm exact live listings through existing access rules.

Prioritize basic stock visibility/history, the selected rotation unlock, then pack listings with qualified complete-set custody and delivery. Avoid gating basic audit/recovery information, charging a new browsing fee or adding fee exemptions as an unselected upgrade reward. Any new history/notification/index persistence needs a bounded implementation and retention plan before development.

### Concrete arrow example

Suppose a seller brings 193 ordinary arrows:

| Location/purpose | Arrows |
| --- | ---: |
| One genuine shelf sample | 1 |
| Active lot: 64 arrows for an example whole-lot price of twenty coins | 64 |
| Restock buffer, deposited as two additional stacks | 128 |
| Total seller goods in custody | 193 |

A buyer receives 64 genuine arrows. The one display arrow remains. If automatic restock is enabled, 64 buffer arrows become the next active lot at the same quantity/price. Seller goods remaining are 129: one sample, 64 listed and 64 buffered. Nothing is copied from the shelf.

This is an illustration of intended combined behavior, not a claim that shelf custody is currently implemented. Twenty coins is an example seller price chosen to make the five-percent tax easy to illustrate, not an official arrow valuation.

### Full example: Alex opens a shop; Jordan buys

This is a walkthrough of the PROPOSED shelf extension with the current market rules. It is not a report of an installed shelf sale or a recommended market price list.

**Alex, an ordinary non-OP seller:**

1. Activates/carries an owned Server Card, then pays the existing ten-coin opening fee at the teller for five listing slots. Their assigned column remains server-managed.
2. Names the stall `Alex's Trail Supplies`. Its shelf and barrel are linked to the same stall/account ID.
3. Deposits one arrow, one cooked beef and one spare plain shield through Manage Display. These are genuine separate samples; a second shield is needed if one is also for sale. No direct hand-swapping.
4. Lists actual goods through the owner menu:64arrows for20coins,16cooked beef for5coins,1plain shield for10coins. Three active listings occupy three of the five purchased listing slots. The goods move to the assigned registered market storage upstairs automatically.
5. Deposits two64-arrow stacks into an enabled restock template for the exact64-arrow/20coin listing. Nothing is manually dropped into upstairs chests. Including the sample, Alex originally supplies193arrows; food display/listing requires17beef and shield display/listing requires2shields.

**Jordan, an ordinary non-OP buyer:**

1. Carries an activated owned Server Card and has50available coins. They need no stall, column, OP permission or bank-claim membership.
2. Sees Alex's three samples and taps the shelf OR barrel. The native inventory/swap is canceled and Alex's buyer catalog opens.
3. Selects `64 arrows —20coins`, inspects the real listing and confirms. This buys64arrows for20TOTAL, not20per arrow and not the one sample on the shelf.
4. After valid native delivery/custody confirmation, Jordan has64new arrows and30available coins. Alex gains19pending sales coins;1coin of five-percent sales tax enters the existing fee-routing system. Pending earnings are Alex's money but need ordinary teller collection before spending. There is no extra shelf charge.
5. If the restock template can complete safely,64buffer arrows become the next active64-arrow/20coin lot. Remaining arrows in Alex's custody are1sample+64active+64buffer=129. No upstairs access by Jordan or Alex is needed, and the sample is never copied into the purchase.

Both players see a real receipt/result, not a success message based on an unverified inventory write. Stock already sold, changed prices, an invalid card, lost proximity, full inventory, maintenance and ambiguous delivery follow the guide's revalidation/recovery rules.

## 6. What the upstairs storage means for you

The current player-column contract has TWENTY columns. Each has FOUR double chests:

| Role in each column | Purpose |
| --- | --- |
| Market A | Registered market custody |
| Market B | Registered market custody |
| Market C | Registered market custody |
| Special Requests | Separate request-service custody |

That is 60 market double chests plus 20 request double chests: 80 pairs total. Each market column has 162 native slots; the request chest has 54 separate slots. The market registry intentionally handles the 60 market pairs, while the full column registry includes all 80.

The first confirmed stall OR request service reserves one exclusive column for that account; a second service reuses it. Card activation alone allocates none. Buying from shops allocates none. Opening requests first does not free-unlock the paid stall tier.

The three market chests are not individually assigned as 'A=for sale, B=buffer, C=spares.' The custody system owns native slot placement and keeps active lots, buffers and recovery identities separate. Do not reorganize whole chests based on an invented convention. The request chest must not become overflow for shops or displays.

Adding one three-slot display shelf per stall adds at most 60 downstairs sample slots. It does NOT replace the upstairs chests, add 60 double chests, increase listing tiers or give customers/owners upstairs access. Display samples need a separate owner-tracked shelf registry; they cannot be smuggled into the existing adapter that requires a joined 54-slot chest.

### What you should normally do

- Keep chests, pairings, registered coordinates and column IDs stable.
- Inspect status/ownership/capacity using supported diagnostics.
- Restock through the owner Restock flow; help sellers use it instead of putting items into random chests.
- Keep personal supplies and proposed team-prize stock outside registered customer custody unless a supported deposit process assigns them correctly.
- Use supported collection/recovery tools for failed or full-inventory deliveries.

### What not to do while trading is open

- Do not drag stacks between customers' registered chests, remove items for display, drop new stock into slots, rename stored goods or swap a chest's role by hand.
- Do not copy filled storage with a structure command or reload a bank template over it.
- Do not use a display shelf as an extra source of stock while the same item remains recorded upstairs.
- Do not grant team members or stall owners bank-claim membership/OP access for routine shop management.

Current OP access can let you open and inspect native containers; the code does not make every such edit safe or automatically turn it into a sale. If an actual manual repair is necessary: close affected trading/enable maintenance, take a verified paired backup, record the issue, perform only a reviewed repair, reconcile native items against custody and financial records, then reopen. Back up world AND matching packs/ledger; rolling back only one can duplicate or lose goods.

## 7. Protection requirements for shelves

Native shelf interactions exchange real items; leaving a shelf unpowered does NOT disable its ordinary hand swap. The shop extension must cancel it and open the menu. Powered shelves add hotbar-swap behavior, so public shop shelves should stay unpowered and refuse powering/swap paths.

Register each shelf by bank ID, stall ID, exact dimension/position/type and owner mapping. Update exact customer-fixture policies rather than allowing all shelf blocks in the bank. Preserve every other staff-only restriction. Opening a service on a shelf never authorizes interacting with upstairs chests.

Test taking, inserting, empty-hand use, sneaking, mobile/controller actions, operator interaction, redstone, automation/extraction, destruction and transport as applicable to the actual Bedrock build. Guard power/extraction paths and unknown edits; do not assert a claim flag alone handles them all. A staff OP must use the managed shelf route rather than unpaid swapping of customer samples. Preserve ordinary OP inspection of unrelated bank blocks as currently intended.

All seller/display actions revalidate authenticated owner/account, card, current session, nearby registered block, current bank state and the same stall revision after every form await. No other player can change a display by renaming an item/card or standing at its barrel.

Deposit/return samples with durable intent, actual native observation and exactly-once receipts. If transfer outcome is ambiguous, hold it for recovery rather than issuing another sample. Ordinary maintenance, block removal or restart must never recreate samples from an item name/icon.

## 8. Sold out, changed owner, missing blocks and recovery

- Sold out: show that status in the catalog/sign. Samples remain owned showcase items; labels must not advertise them as directly available stock.
- No samples: keep the shelf empty and the shop functional; do not auto-generate display stock.
- Sample replacement: return the original through observed custody, then accept the replacement. Full inventory retains an owner recovery entitlement.
- Stall abandonment/transfer: return samples to the OLD owner or protected old-owner recovery before a fresh display is assigned. A new owner receives no old samples. Recovery must remain accessible after the seller no longer owns a stall.
- Missing/tampered shelf: disable that display and reconcile, with an operator diagnostic. Do not blindly respawn items; a material stock/financial integrity issue invokes existing maintenance/fence rules.
- Restart: restore registered block/owner/custody identities and unresolved receipts. Do not reset market ownership, columns, prices, coins or listings.

## 9. Fees, storefront styling and Merchant Crown

Recommend no new fee for the first three-slot display. Existing opening/upgrades, five-percent market tax and withdrawal policy remain. Buyers pay the listed whole-lot price, not an additional display charge.

Use a consistent bank-compatible shelf material and sign layout first. Show shop name/seller, 'Samples - tap to browse', and actual active/sold-out status. Owner customization should be bounded and sanitized. Do not show private balances, internal account IDs or long unreadable labels.

The accepted Wealth Crown grants title/banner recognition without chest access, extra native stock, free purchases or more listing slots. A featured directory entry remains an optional separate idea. The accepted tax rebate remains its separate limited financial entitlement; featured directory placement is an optional idea, not an additional selected unlock. Crown ownership and shop ownership are not the same permission.

## 10. Safe rollout plan and verification

1. Survey the CURRENT occupied bank and source layout to find usable shelf/sign cells without obstructing paths, stairs, signs, boards, teller space or storage. No coordinates are assumed by this guide.
2. Freeze the design: BOTH shelf and barrel, same stall ID/menu, samples separate from listings, three samples, no new fee, no powered swaps, ownership/return policy.
3. Prepare the specific schema/fixture/claim/UI/custody migration and test plan for approval. Source-derived layout changes require all matching aliases, registry hashes and packages to agree. Preserve unrelated current admin-placement work.
4. Implement in an isolated development copy. Candidate files: `src/runtime/bank.ts`, `bank_protection_bridge.ts`, source-generated layout/packaging, `src/gameplay/index.ts`, `stall_ui.ts`, dedicated display-sample custody, compatibility bank/claim fixtures and their tests. Do not edit generated layout alone or casually expand the existing 54-slot market adapter.
5. Test with actual NON-OP buyers and sellers, missing/foreign/offhand cards, no money/full inventories, concurrent purchases, ownership changes, all blocked swap/extraction paths, exact metadata, source receipts, restart, filled-bank preservation and display sample recovery.
6. Verify bank/claim event cooperation: native opening stays canceled while deferred custom UI works; a second listener must not leave ordinary buyers blocked without a service. Verify phone/iPad rendering, hit targets and forms; OP-only success is not acceptance.
7. Before live work, prepare exact block preimages, matching world+pack backup, a reviewed shelf-only change set and rollback. Do not reload the full occupied bank. No upstairs chest relocation is needed for the recommended version.
8. Native/client checks and actual placement/deployment require their existing separate approvals and resource budgets. This guide does not run a new campaign or change qualification flags.

Relative complexity: physical styling is small, but correct extra sample custody and cross-pack permissions are medium/high. Direct Codex self-review under the inherited no-worker instruction identifies the central risks: admin-only testing, unpaid swaps, cloned rare stock, stale ownership, stockroom edits and mismatched layout hashes. Source/helper tests cannot certify current native shelf behavior or all devices.

## 11. Selected weekly Wilderness hunting cache: direct item award

The user accepts the stronger cache with NOgolden carrots, FOURordinary3minuteSwiftnessIpotions, FOURordinary3minuteFireResistancepotions and NOwind charges. Pearls are reserved for the auction;16cobwebs are now the accepted replacement in the hunting cache:

| Item | Whole team cache | Equal share for four |
| --- | ---: | ---: |
| Ordinary arrows |256 |64 |
| Cooked beef |128 |32 |
| Ordinary unenchanted shields |4 |1 |
| Ordinary Swiftness I potions,3minutes |4 |1 |
| Ordinary Fire Resistance potions,3minutes |4 |1 |
| Cobwebs |16 |4 |

Recommend implementing this as a DIRECT SERVER ITEM AWARD from an explicit fixed weekly manifest. The100coin procurement budget was an OPTIONAL market-stimulation recommendation, not a technical funding requirement; it is withdrawn for this proposed direct-award model. No100coins are removed from the Treasury, bank reserves, team or any player's account. No accompanying100cash is created. Coin backing is unchanged because these materials are not coin issuance; players may later trade them for existing coins normally.

Authorized deliberate prize-item creation is different from cloning a player's escrowed stock into a shelf. The former issues the selected weekly award once; the latter would duplicate an already-owned item while its original remains in custody. Never take customer market stock to build the prize. Keep an immutable week/team/manifest/recipient receipt, native observed item delivery and full-inventory/uncertain-transfer recovery so a restart cannot award it twice.

The server supplies ONE team cache. The team divides it; the full table is not multiplied by four. No passive power, extra health/damage, free repair or free bounty contract/compass is included. Ordinary bounty acceptance stays TWOcoins per target. Potion types/durations are selected as ordinary3minute variants; actual native effects/metadata still need qualification. Generic water potions with descriptive names are not acceptable.

User explicitly requests auction Day12EnderCache to become32pearls. Source now prepares two16pearl stacks, with a source regression test; the legacy-root native certificate became stale and that edit did not change the live auction. The separate1.26.60.6migration later recorded fresh candidate capture/restore evidence; consult its current handoff for package/deployment state rather than treating this design document as a release certificate. User accepts16cobwebs(four per member)instead of hunting-cache pearls: ordinary chase/control supplies without duplicating the auction pearl lot. The replacement and ordinary3minute potions are selected; native metadata/delivery still need qualification. Cobweb placement must obey spawn/base claims and the anti-camping rule; no permission to trap protected recovery areas or grief others' bases. The rest of the kit avoids copying auction Netherite/enchanted gear/books, Totem, enchanted golden apple, XP lot and complete Enchanting/Alchemy/Automation sets.

Claim as genuine loose stacks through a capacity-checked, replay-safe team entitlement. The package is too large to assume one vanilla bundle or opaque shulker. A nominated recipient can collect through supported staged/recovery delivery and divide the actual items; exact recipient/claim-expiry policy remains to be chosen. No ground-spawned prize chest or blind copies after an uncertain write. The plan does not grant live items or alter the current server.

The approved Merchant Charter is a separate maximum20coin TEAM-wide Treasury-backed rebate entitlement: half of actual market sales tax during the following week, expiring at the next result. There is NOlonger a120coin combined weekly cash allocation for these categories: the hunting cache has a fixed ITEM manifest, and the20coin Charter is the weekly category coin commitment here. That does not remove ordinary Mega, bounty, Ascension or other protected commitments.

## Source basis

- `src/gameplay/index.ts`, `stall_ui.ts`, `bank_access.ts`: canceled native stall interaction, buyer/owner routing, paired-card eligibility.
- `src/runtime/bank.ts` and compatibility `vendor/landclaim/scripts/bank-bridge.js`: public versus staff areas, OP interaction and exact fixtures.
- `src/core/player_storage_columns.ts`, `src/runtime/bank_storage.ts`, `src/gameplay/storage_builder.ts`: 20 four-chest columns, 60 market pairs and separate request custody.
- `src/gameplay/restock_ui.ts`: inventory deposits, exact templates, no native chest inventory exposure.
- `src/core/auction_calendar.ts`: existing auction lots checked before proposing a distinct team prize.
- [Official shelf overview](https://www.minecraft.net/en-us/updates/copper-age-drop): three displayed slots and native/powered swap behavior. Actual addon compatibility and item custody remain to be verified.

Paths above are relative to `server-addons/economy/` except the compatibility vendor path. Do not use the older 60-pair template description to omit the newer separate 20 request chests, or mistake historical source evidence for certification of a deployed shelf shop.
