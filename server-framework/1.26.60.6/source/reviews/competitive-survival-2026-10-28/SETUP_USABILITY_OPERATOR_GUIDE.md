# Setup usability and gazebo operator guide

Candidate version 1.3.1, 2026-10-29. Installation and device acceptance are tracked separately in [implementation status](SETUP_USABILITY_IMPLEMENTATION_STATUS.md). These instructions describe the amended candidate; they do not assert that the running server already has it.

## Building and navigation

Open Admin, choose **Get Admin Tool**, and keep one inventory slot free. Close the form to build; use the tool to reopen the remembered category. Permission and current state are checked again when you act. An uncertain result must be inspected before retrying.

Structure Placement includes the arena, gazebo, Nether hub, World Map Monument and Bounty Board. Arena height means the intended entrance/standing Y; its model origin is three blocks lower. For example, entrance Y 4 means origin Y 1. Review the actual terrain, footprint, rotation and entrance before confirming.

Placement can preview moving supported ambient mobs and dropped items aside. It retains their identities and verifies safe loaded destinations. Players must leave. Named, tamed, attached, container-bearing or otherwise unsupported entities require separate review. A partial relocation stays held for inspection.

## Moving an already registered arena

Use **Change Saved Arena Height** for the existing arena; ordinary placement is not the relocation workflow. Keep maintenance enabled and resolve matches, queues, stakes and saved return/recovery obligations first. Load both heights and remove players and entities from the complete move volume.

The preview keeps the same footprint and rotation, shows both entrance heights, the support-sensitive originals to detach, and the exact stale source-only blocks to remove. It requires an actual clean-stopped paired world, behavior-pack, resource-pack and configuration backup. **Request Verified Host Backup** records a short-lived request; the host verifies the stopped backup and acknowledges that exact request. A typed path or checkbox cannot authorize movement.

After the verified move, restart and check entrance, checkpoints, arena spawns and protection before reopening play. If status is **HELD**, preserve the paired and native backups and inspect the recorded partial operation. Do not repeat placement or clear the old bounding box. Native qualification must pass before the candidate enables this operation.

## Labels and counters

Public bank labels are limited to the bank claim, public floor and local fixture area. Upstairs storage labels are visible to actual Operators physically upstairs. Storefront labels use the chosen shop name above the shelf. Counter and lottery-terminal definitions use supported full-block geometry; actual phone/iPad rendering still needs acceptance after resource-pack refresh.

## Gazebo

Place and register the gazebo, then open **Gazebo Host Setup** in maintenance mode. Select its actual registered rotation and review the host feet and clear approach coordinates. The host occupies the reviewed edge position, leaving the center walkway open. Reconnect the saved host when possible; use replacement only when intended.

The host and registered backup block open the same **Lottery & Auctions** menu:

- Daily Lottery
- Mega Lottery
- Crown Auction
- My Entries & Rewards
- Rules & Times

Lottery confirmation shows the round, quantity, cost and resulting balance. Payment automatically registers entries. Crown Auction shows the opening/next minimum, leader, deadline and your held funds. **Ranked bidders & history** shows accepted evidence; older missing history is disclosed. Rewards remain in the existing collection system.

## Listings and shelves

Choose **List New Lot**, select an exact inventory variant by its icon and details, then set units per purchase, coins per purchase and total stock. Stock must be a whole multiple, with up to sixteen complete purchases in one stock pool. For example, 128 cobblestone at 16 units and 5 coins per purchase gives eight purchases using one listing slot. Matching units left over remain in inventory.

**Listing Shelf** selects real listing stock for display. Displayed originals remain part of that listing's saleable goods. Buying the final displayed unit recalls and delivers that original; restocking makes the listing eligible again. Mixed packs remain complete. When all stock is gone the shelf shows Sold out. Legacy independent display samples return once to their original owner; full/offline returns stay held safely for later collection.

Item Requests use text search followed by a small icon picker and exact goods/reward confirmation. Jobs describe services; Bounties describe PvP contracts. Bounty rows show their saved amounts, terms and expiry; **Rules & Fees** explains the applicable policy.

## Final world map and season launch

At the registered World Map Monument, open preparation and mounting guidance. Finish town placement before preparing the final 8×8 snapshot. Use 64 distinct real maps at one zoom, check their native centers and neighboring edges, fill all pixels, lock them, then mount northern coverage in the top row and western coverage at the left of each row. The guide provides each actual frame coordinate for the registered rotation.

Operator map reports record observations. They do not certify map pixels, native identities/locks, restart persistence or a Day 0 freeze. Check every mounted map on the phone/iPad and again after restart. Leave unknown map identities unrecorded.

**Launch Competitive Season** starts the persistent season schedule; it does not commission the bank or finish physical setup. Leave it pending until the separately reviewed launch conditions are met. Existing deposit audio is preserved.

## Resource refresh and client observations

The paired behavior/resource manifests use version1.3.1 while retaining their existing pack identities. After an approved installation, reconnect with the updated server resource pack. Inspect the counter barrel, stationary host and [board icon preview](BOARD_ICON_PREVIEW.png) on both devices. Market, wealth, Item Requests and the separate bounty caption retain readable text beside their pictograms.

The glyph atlas uses the [developer community’s documented custom emoji page format](https://wiki.bedrock.dev/text/custom-emojis), on pageE6 rather than replacing vanilla symbols. Its256×256RGBA output is deterministic and checked by pack validation. This is asset/layout evidence; actual TextPrimitive rendering still needs phone/iPad observation.
