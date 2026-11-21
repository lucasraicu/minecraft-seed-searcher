# Protected shelf storefronts: buyer, seller and operator guide

Prepared 2026-10-28. This is a source-informed design proposal, not an installed feature or permission to remodel the current bank. Existing economy, ownership and custody records must be preserved.

## 1. The stall uses BOTH a shelf and a barrel

Keep the existing registered barrel as the shop counter. Add one unpowered shelf above or behind it for three visible, seller-owned samples. Both registered blocks would open the same stall menu, with the correct buyer/owner view.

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

### Placement: compact freestanding shop counters, not wall displays

The user wants existing information panels preserved. The storefront does NOT have to be attached to a building wall. Recommend a narrow freestanding counter-cap or open display frame at/near each existing barrel, with the shelf facing the customer aisle:

```text
+--------------------+
| Small shop name    |   own label, not a large information wall panel
+--------------------+
| [sample][  ][  ]    |   unpowered shelf, three visible samples
+--------------------+
| Existing barrel    |   same stall ID/menu
+--------------------+
```

A slim post/backboard can make the small stand look supported without using an information wall. Keep it visually open and counter-sized; do not assume twenty large booths or new islands will fit in the center. Use existing perimeter/counter positions where possible, preserving teller sightlines, chairs, entry/stairs and clear approaches to all panels. Aim for two-block local circulation and a wider main entry-to-teller route where geometry permits; these are design targets, not already-qualified dimensions.

Source check: bank layout is33by37blocks in footprint with20registered stall positions and18existing shop signs; the signs are one block ABOVE their barrel coordinates. The active presentation also has large market/wealth panels near local sidewallZ22 and a request panel near the teller area. Therefore the existing sign cell cannot simply become a shelf without relocating/re-registering the small shop label, and large information panels must not be used as generic shelf mounting points.

Preview ONE prototype at an actual source/occupied-world-surveyed stall, then map the remaining units. Some locations may require a small offset or a different open stand to keep panels/chairs clear. No exact new coordinates or assertion that all20identical units already fit is made here. Preserve every existing stall ID and upstairs binding if any registered barrel must move; moving just the physical block is not a migration.

'Automatically synced' means shelf/barrel route to the SAME authoritative shop catalog, owner and actual listing/stock/price status. It does not mean a redstone connection, moving items from upstairs every frame, or making a second copy of sale stock. The three physical samples remain separate seller-owned showcase items. Current menus and future display labels can refresh from committed stock changes, showing sold-out status; direct physical sample-taking stays blocked. No automatic sample-item cloning is proposed.

### Visual finish: match the existing bank, not a separate wooden market

User asks whether new barrels have already been added and wants cohesive supports. No new barrels, shelves or stands have been placed for this proposal. Existing registered `economy:market_stall` blocks use vanilla barrel side/top/bottom textures; those are the shop counters described here, not a newly created regular public storage chest. Source layout is not a fresh inspection of every live world block.

Recommended palette for a prototype, NOT yet a user-selected build: smooth quartz block/slab base or trim, stripped birch backing/upright, birch shelf, short birch shop-name sign, and restrained ordinary lantern lighting where the layout permits. Quartz and birch already appear in the bank's counters/walls/chairs. Keep the existing warm barrel front rather than introducing a different dark, bulky shop booth for each seller.

The barrel/counter forms the lower portion of the unit. A shelf sits above/in front of a slim backing, with the small label above or beside it. A stripped-birch backing post supplies the visual support; it need not attach to an information wall. The backing/base must occupy surveyed free cells, not replace quartz walls/panels without review. Avoid wide side pillars, heavy roofs, hanging clutter or new redstone machinery. Use one consistent small counter design, with only restrained owner/name/crown accents.

Maintain clear panel viewing/interaction areas and teller/entry/stair circulation. A matching single prototype must be reviewed at actual player eye height/on phone before extending to all20stalls; exact footprint/support cells are not yet native-qualified. The proposed look and data sync require no redstone connection between shelf and barrel. This is a styling recommendation and clarification, not completed world construction.

## 2. Why normal players can use a protected storefront

Bank protection already permits registered customer services while denying ordinary container access. Current stall interaction cancels the native container opening and schedules `handleStallInteraction`, which chooses the buyer or owner menu from authenticated account ownership. A shelf extension must use that same pattern.

An ordinary buyer does NOT need OP status, bank-claim membership, a stall of their own, or an upstairs storage column. In the selected current bank runtime, they DO need an activated personal Bank Card, carried anywhere in inventory or offhand, plus enough available coins for a purchase. Activation and replacement are free at the teller. The card does not itself store money or grant building permissions.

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

1. Activate a Bank Card for free and carry it; deposit diamonds or otherwise obtain available coins.
2. Walk through the public market. Shelf samples and seller labels help identify a shop's specialty.
3. Tap its shelf OR barrel. Native hand/hotbar/container exchange is canceled. The same seller catalog opens.
4. Inspect an active listing's real name, enchantments/durability or other supported metadata, quantity and WHOLE-LOT price. Samples do not prove exact stock or reserve it.
5. Confirm the purchase. Recheck proximity, bank/account health, price, ownership, inventory capacity and whether the lot is still available.
6. Transfer the genuine item through the existing protected custody path and credit the seller's net pending earnings. Apply normal five-percent tax with its existing rounding carry. No separate shelf surcharge is proposed.

If another buyer got there first, the menu refreshes instead of charging for missing stock. Full inventory or uncertain delivery follows the existing recovery rules; do not dump goods on the floor or blindly issue another copy. During maintenance, allow only the read-only behavior the current system supports; no sale should bypass a safety fence just because a menu is open.

No buyer can walk upstairs to collect a purchased item. The server moves it from registered custody to their inventory/recovery entitlement.

## 5. Seller walkthrough

1. Activate a card, then use Teller -> Bank Card Services to open a stall and allocate the appropriate storage column. Existing prices remain ten coins for five listings, another ten for ten, another twenty for twenty.
2. Carry goods to the stall and use List Item. Select the real stack, quantity and whole-lot price. The server moves the offered goods into registered upstairs custody; the barrel is not a chest to fill manually.
3. Use the proposed Manage Display option to deposit up to three samples from your actual inventory. Deposit one item per sample by default; show the return/custody terms before confirmation.
4. Set the shop name and sample choices. The sign says samples/showcase; customers see exact offers in the catalog. A sample is not automatically purchasable or a guarantee that an identical listing is active.
5. Use Restock to create a template from a real listing. Deposit matching stock through that menu. Existing restock preserves the exact item identity, bundle quantity and seller-set price; special items need their existing individual approval.
6. Collect pending sales earnings through the teller when needed for spending. Read-only balance/rank visibility remains unchanged.

Display samples cost the seller real items in custody, not a new coin fee. They are still owned and returnable. A rare item with no spare copy can be sold with its exact menu preview without being put on display; do not mint a second rare item as a decorative copy.

Display samples are separate from active listings and restock buffers. Changing a sample does not reprice a listing, create free stock or consume a request chest. A later system showing actual listed stock in the shelf would need a different, qualified multi-location escrow design.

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

1. Activates/carries an owned Bank Card, then pays the existing ten-coin opening fee at the teller for five listing slots. Their assigned column remains server-managed.
2. Names the stall `Alex's Trail Supplies`. Its shelf and barrel are linked to the same stall/account ID.
3. Deposits one arrow, one cooked beef and one spare plain shield through Manage Display. These are genuine separate samples; a second shield is needed if one is also for sale. No direct hand-swapping.
4. Lists actual goods through the owner menu:64arrows for20coins,16cooked beef for5coins,1plain shield for10coins. Three active listings occupy three of the five purchased listing slots. The goods move to the assigned registered market storage upstairs automatically.
5. Deposits two64-arrow stacks into an enabled restock template for the exact64-arrow/20coin listing. Nothing is manually dropped into upstairs chests. Including the sample, Alex originally supplies193arrows; food display/listing requires17beef and shield display/listing requires2shields.

**Jordan, an ordinary non-OP buyer:**

1. Carries an activated owned Bank Card and has50available coins. They need no stall, column, OP permission or bank-claim membership.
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

The proposed Wealth Crown can add a temporary gold-colored shop label/banner and featured directory entry without granting chest access, extra native stock, free purchases or more listing slots. The proposed tax rebate remains its separate limited financial entitlement. Crown ownership and shop ownership are not the same permission.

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

The user accepts the stronger cache with amendments: NOgolden carrots, FOURSwiftnessIpotions, NOwind charges, and previously ADD32ender pearls. The latest request instead reserves pearls for the auction and asks for a replacement in the hunting cache. Other quantities are retained as selected kit direction; the replacement item below is a recommendation pending selection:

| Item | Whole team cache | Equal share for four |
| --- | ---: | ---: |
| Ordinary arrows |256 |64 |
| Cooked beef |128 |32 |
| Ordinary unenchanted shields |4 |1 |
| Swiftness I potions |4 |1 |
| Fire Resistance potions |4 |1 |
| Cobwebs (replacement recommendation, not yet selected) |16 |4 |

Recommend implementing this as a DIRECT SERVER ITEM AWARD from an explicit fixed weekly manifest. The100coin procurement budget was an OPTIONAL market-stimulation recommendation, not a technical funding requirement; it is withdrawn for this proposed direct-award model. No100coins are removed from the Treasury, bank reserves, team or any player's account. No accompanying100cash is created. Coin backing is unchanged because these materials are not coin issuance; players may later trade them for existing coins normally.

Authorized deliberate prize-item creation is different from cloning a player's escrowed stock into a shelf. The former issues the selected weekly award once; the latter would duplicate an already-owned item while its original remains in custody. Never take customer market stock to build the prize. Keep an immutable week/team/manifest/recipient receipt, native observed item delivery and full-inventory/uncertain-transfer recovery so a restart cannot award it twice.

The server supplies ONE team cache. The team divides it; the full table is not multiplied by four. No passive power, extra health/damage, free repair or free bounty contract/compass is included. Ordinary bounty acceptance stays TWOcoins per target. Exact potion duration/type and actual native effects/metadata still need qualification; generic water potions with descriptive names are not acceptable.

User explicitly requests auction Day12EnderCache to become32pearls. Source now prepares two16pearl stacks, with a source regression test; existing native qualification no longer matches and no new package/live auction was changed. Recommend16cobwebs(four per member)instead of hunting-cache pearls: ordinary chase/control supplies without duplicating the auction pearl lot. This replacement has not been selected by the user. Cobweb placement must obey spawn/base claims and the anti-camping rule; no permission to trap protected recovery areas or grief others' bases. The rest of the kit avoids copying auction Netherite/enchanted gear/books, Totem, enchanted golden apple, XP lot and complete Enchanting/Alchemy/Automation sets.

Claim as genuine loose stacks through a capacity-checked, replay-safe team entitlement. The package is too large to assume one vanilla bundle or opaque shulker. A nominated recipient can collect through supported staged/recovery delivery and divide the actual items; exact recipient/claim-expiry policy remains to be chosen. No ground-spawned prize chest or blind copies after an uncertain write. The plan does not grant live items or alter the current server.

The proposed Merchant Charter remains a separate maximum20coin Treasury-backed rebate entitlement if selected. There is NOlonger a120coin combined weekly cash allocation for these categories: the hunting cache has a fixed ITEM manifest, and the20coin Charter is the only proposed direct weekly coin commitment here. That does not remove ordinary Mega, bounty, Ascension or other protected commitments.

## Source basis

- `src/gameplay/index.ts`, `stall_ui.ts`, `bank_access.ts`: canceled native stall interaction, buyer/owner routing, paired-card eligibility.
- `src/runtime/bank.ts` and compatibility `vendor/landclaim/scripts/bank-bridge.js`: public versus staff areas, OP interaction and exact fixtures.
- `src/core/player_storage_columns.ts`, `src/runtime/bank_storage.ts`, `src/gameplay/storage_builder.ts`: 20 four-chest columns, 60 market pairs and separate request custody.
- `src/gameplay/restock_ui.ts`: inventory deposits, exact templates, no native chest inventory exposure.
- `src/core/auction_calendar.ts`: existing auction lots checked before proposing a distinct team prize.
- [Official shelf overview](https://www.minecraft.net/en-us/updates/copper-age-drop): three displayed slots and native/powered swap behavior. Actual addon compatibility and item custody remain to be verified.

Paths above are relative to `server-addons/economy/` except the compatibility vendor path. Do not use the older 60-pair template description to omit the newer separate 20 request chests, or mistake historical source evidence for certification of a deployed shelf shop.
