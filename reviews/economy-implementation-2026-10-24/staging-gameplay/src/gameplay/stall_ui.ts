/**
 * Central Bank & Player Economy — Market Stall UI & Shop Interactions
 * Implements stall claiming, owner listing (delist/reprice/list/abandon),
 * and buyer purchase flows with strict inventory reacquisition and milestone #8 triggers.
 */

import {
  ActionFormData,
  MessageFormData,
  ModalFormData,
  type ActionFormResponse,
  type MessageFormResponse,
  type ModalFormResponse,
} from "@minecraft/server-ui";
import { type Player, type Block, type EntityInventoryComponent } from "@minecraft/server";
import type {
  EconomyPlatform,
  StallRecord,
  LotRecord,
} from "./types.js";
import {
  SessionManager,
  sanitizeDisplayName,
  validateIntegerText,
} from "./validation.js";
import type { ServerMilestonesCompanion } from "./advancements.js";

/**
 * Handles block interaction on a registered market stall chest.
 */
export async function handleStallInteraction(
  player: Player,
  block: Block,
  platform: EconomyPlatform,
  milestonesCompanion?: ServerMilestonesCompanion
): Promise<void> {
  if (!player.isValid) return;

  const stallMeta = platform.bank.stallAt(block);
  if (!stallMeta) return;

  if (!SessionManager.acquire(player, "stall")) {
    player.sendMessage("§e[Market Stall] You already have an open menu.");
    return;
  }

  try {
    const accountId = platform.account(player);
    const canMutate = platform.bank.canMutate(player);

    if (!canMutate) {
      await showNotice(
        player,
        "§cStall Inactive",
        "Market stall interactions are currently unavailable (bank maintenance, uncommissioned, or gateway paused)."
      );
      return;
    }

    const ledger = platform.engine.getLedger();
    const stall = ledger.stalls.get(stallMeta.id);

    if (!stall) {
      // Unclaimed stall
      await handleClaimFlow(player, stallMeta.id, stallMeta.location, platform);
    } else if (stall.ownerAccountId === accountId) {
      // Owner interaction
      await handleOwnerMenu(player, stall, platform, milestonesCompanion);
    } else {
      // Buyer interaction
      await handleBuyerMenu(player, stall, platform);
    }
  } finally {
    SessionManager.release(player);
  }
}

/**
 * Stall Claiming Flow
 */
async function handleClaimFlow(
  player: Player,
  stallId: string,
  location: { dimension: string; x: number; y: number; z: number },
  platform: EconomyPlatform
): Promise<void> {
  if (!player.isValid) return;
  const accountId = platform.account(player);

  const modal = new ModalFormData()
    .title("§6Claim Market Stall")
    .textField(
      "Enter a display name for your new stall (max 24 characters):",
      "e.g. Diamond Emporium",
      { defaultValue: `${player.name}'s Shop` }
    )
    .submitButton("Confirm Claim");

  const res: ModalFormResponse = await modal.show(player);
  if (res.canceled || !res.formValues) return;

  const rawName = String(res.formValues[0] ?? "");
  const sanitized = sanitizeDisplayName(rawName, 24);
  if (sanitized.length === 0) {
    player.sendMessage("§cStall name cannot be empty.");
    return;
  }

  // Confirmation
  const confirm = new MessageFormData()
    .title("§6Confirm Stall Claim")
    .body(
      `§eClaim Details:\n\n` +
      `§7Stall ID: §f${stallId}\n` +
      `§7Shop Name: §f${sanitized}\n` +
      `§7Owner: §f${player.name}\n\n` +
      `§fClaim this market stall?`
    )
    .button1("§aClaim Stall")
    .button2("§cCancel");

  const confirmRes: MessageFormResponse = await confirm.show(player);
  if (confirmRes.selection !== 0) return;

  // REACQUIRE AFTER AWAIT
  if (!player.isValid) return;
  if (!platform.bank.canMutate(player)) {
    player.sendMessage("§cClaim failed: bank conditions changed.");
    return;
  }

  const claimRes = platform.engine.claimStall(accountId, stallId, sanitized, location);
  if (!claimRes.ok) {
    player.sendMessage(`§cClaim failed: ${claimRes.error.message}`);
    return;
  }

  platform.bank.refreshDisplays();
  player.sendMessage(`§a[Market Stall] Successfully claimed §f${sanitized}§a! Tap again to manage your listings.`);
}

/**
 * Owner Management Menu
 */
async function handleOwnerMenu(
  player: Player,
  stall: StallRecord,
  platform: EconomyPlatform,
  milestonesCompanion?: ServerMilestonesCompanion
): Promise<void> {
  if (!player.isValid) return;

  const activeLotCount = stall.lotIds.length;

  const form = new ActionFormData()
    .title(`§6Stall: ${stall.displayName}`)
    .body(
      `§7Stall ID: §8${stall.stallId}\n` +
      `§7Active Listings: §e${activeLotCount} / 10\n\n` +
      `§fSelect a management action:`
    )
    .button("§aView Active Listings\n§8Reprice or delist items", "textures/items/book_written")
    .button("§6List New Lot\n§8Offer an item from inventory", "textures/items/emerald")
    .button("§eRename Stall\n§8Update shop display name", "textures/items/sign")
    .button("§cAbandon Stall\n§8Close shop and return goods", "textures/ui/cancel");

  const res: ActionFormResponse = await form.show(player);
  if (res.canceled || res.selection === undefined) return;

  switch (res.selection) {
    case 0:
      await handleOwnerListingsList(player, stall, platform);
      break;
    case 1:
      await handleOwnerCreateListing(player, stall, platform, milestonesCompanion);
      break;
    case 2:
      await handleOwnerRename(player, stall, platform);
      break;
    case 3:
      await handleOwnerAbandon(player, stall, platform);
      break;
  }
}

/**
 * Displays active listings for the stall owner to reprice or delist.
 */
async function handleOwnerListingsList(
  player: Player,
  stall: StallRecord,
  platform: EconomyPlatform
): Promise<void> {
  if (!player.isValid) return;
  const ledger = platform.engine.getLedger();

  const lots: LotRecord[] = [];
  for (const lotId of stall.lotIds) {
    const lot = ledger.lots.get(lotId);
    if (lot && lot.status === "ACTIVE") {
      lots.push(lot);
    }
  }

  if (lots.length === 0) {
    await showNotice(player, "§6Active Listings", "You currently have no active items listed in this stall.");
    return;
  }

  const form = new ActionFormData()
    .title("§6Your Active Listings")
    .body(`§7Select an item to reprice or delist:`);

  for (const lot of lots) {
    const name = lot.itemPreview.nameTag || lot.itemPreview.typeId;
    form.button(`§f${name} x${lot.count}\n§6${lot.priceCoins} coins`, "textures/items/chest");
  }

  const res: ActionFormResponse = await form.show(player);
  if (res.canceled || res.selection === undefined) return;

  const selectedLot = lots[res.selection];
  if (!selectedLot) return;

  await handleLotOptions(player, selectedLot, stall, platform);
}

/**
 * Owner options for a specific listing: Reprice or Delist.
 */
async function handleLotOptions(
  player: Player,
  lot: LotRecord,
  stall: StallRecord,
  platform: EconomyPlatform
): Promise<void> {
  if (!player.isValid) return;
  const itemName = lot.itemPreview.nameTag || lot.itemPreview.typeId;

  const form = new ActionFormData()
    .title(`§6Listing: ${itemName}`)
    .body(
      `§7Item: §f${itemName} x${lot.count}\n` +
      `§7Current Price: §6${lot.priceCoins} coins\n` +
      `§7Revision: §8${lot.revision}\n\n` +
      `§fChoose an action:`
    )
    .button("§eReprice Lot\n§8Change coin price", "textures/items/gold_ingot")
    .button("§cDelist Lot\n§8Return item to inventory", "textures/ui/cancel");

  const res: ActionFormResponse = await form.show(player);
  if (res.canceled || res.selection === undefined) return;

  if (res.selection === 0) {
    // Reprice
    const modal = new ModalFormData()
      .title("§eReprice Lot")
      .textField(
        `Enter new integer price (1–9999 coins for entire lot):`,
        "1–9999",
        { defaultValue: String(lot.priceCoins) }
      )
      .submitButton("Confirm New Price");

    const modalRes: ModalFormResponse = await modal.show(player);
    if (modalRes.canceled || !modalRes.formValues) return;

    const validatedPrice = validateIntegerText(String(modalRes.formValues[0]), 1, 9999, "Price");
    if (!validatedPrice.valid) {
      player.sendMessage(`§c${validatedPrice.error}`);
      return;
    }

    const confirm = new MessageFormData()
      .title("§eConfirm Reprice")
      .body(
        `§7Item: §f${itemName} x${lot.count}\n` +
        `§7Old Price: §6${lot.priceCoins} coins\n` +
        `§7New Price: §6${validatedPrice.value} coins\n\n` +
        `§fConfirm price update?`
      )
      .button1("§aUpdate Price")
      .button2("§cCancel");

    const cRes: MessageFormResponse = await confirm.show(player);
    if (cRes.selection !== 0) return;

    // REACQUIRE AFTER AWAIT
    if (!player.isValid) return;
    if (!platform.bank.canMutate(player)) {
      player.sendMessage("§cReprice failed: bank conditions changed.");
      return;
    }

    const accountId = platform.account(player);
    const repriceRes = platform.engine.repriceLot(
      accountId,
      lot.lotId,
      validatedPrice.value,
      lot.revision
    );

    if (!repriceRes.ok) {
      player.sendMessage(`§cReprice failed: ${repriceRes.error.message}`);
      return;
    }

    platform.bank.refreshDisplays();
    player.sendMessage(`§a[Market Stall] Lot repriced to §6${validatedPrice.value} coins§a.`);
  } else if (res.selection === 1) {
    // Delist
    const confirm = new MessageFormData()
      .title("§cConfirm Delist")
      .body(
        `§7Item: §f${itemName} x${lot.count}\n` +
        `§7Price: §6${lot.priceCoins} coins\n\n` +
        `§fDelist this lot and return the items to your inventory?`
      )
      .button1("§cDelist Lot")
      .button2("§7Cancel");

    const cRes: MessageFormResponse = await confirm.show(player);
    if (cRes.selection !== 0) return;

    // REACQUIRE AFTER AWAIT
    if (!player.isValid) return;
    if (!platform.bank.canMutate(player)) {
      player.sendMessage("§cDelist failed: bank conditions changed.");
      return;
    }

    const accountId = platform.account(player);
    const delistRes = platform.engine.delistLot(accountId, lot.lotId, lot.revision);
    if (!delistRes.ok) {
      player.sendMessage(`§cDelist failed: ${delistRes.error.message}`);
      return;
    }

    platform.bank.refreshDisplays();
    player.sendMessage(`§a[Market Stall] Lot delisted. Returned §f${delistRes.value.returnedCount} items§a.`);
  }
}

/**
 * Listing a new lot from the owner's inventory.
 */
async function handleOwnerCreateListing(
  player: Player,
  stall: StallRecord,
  platform: EconomyPlatform,
  milestonesCompanion?: ServerMilestonesCompanion
): Promise<void> {
  if (!player.isValid) return;

  if (stall.lotIds.length >= 10) {
    await showNotice(player, "§cListing Limit Reached", "This stall already has the maximum of 10 active listings.");
    return;
  }

  // Scan player inventory for valid ItemStacks
  const invComp = player.getComponent("minecraft:inventory") as EntityInventoryComponent | undefined;
  if (!invComp || !invComp.container) {
    player.sendMessage("§cUnable to access player inventory.");
    return;
  }

  const container = invComp.container;
  const eligibleSlots: { slot: number; typeId: string; nameTag?: string; amount: number }[] = [];

  for (let slot = 0; slot < container.size; slot++) {
    const item = container.getItem(slot);
    if (item && item.typeId !== "economy:bank_card") {
      eligibleSlots.push({
        slot,
        typeId: item.typeId,
        nameTag: item.nameTag,
        amount: item.amount,
      });
    }
  }

  if (eligibleSlots.length === 0) {
    await showNotice(player, "§cNo Items", "You do not have any eligible items in your inventory to sell.");
    return;
  }

  const slotOptions = eligibleSlots.map(
    (s) => `Slot ${s.slot}: ${s.nameTag || s.typeId} (x${s.amount})`
  );

  const modal = new ModalFormData()
    .title("§6List Item For Sale")
    .dropdown("Select item from inventory:", slotOptions, { defaultValueIndex: 0 })
    .textField("Quantity to sell (1 to stack count):", "1", { defaultValue: "1" })
    .textField("Total price for the entire lot (1–9999 coins):", "10", { defaultValue: "10" })
    .submitButton("Review Listing");

  const modalRes: ModalFormResponse = await modal.show(player);
  if (modalRes.canceled || !modalRes.formValues) return;

  const selectedIndex = typeof modalRes.formValues[0] === "number" ? modalRes.formValues[0] : 0;
  const chosenSlotMeta = eligibleSlots[selectedIndex];
  if (!chosenSlotMeta) return;

  const rawQty = String(modalRes.formValues[1] ?? "");
  const rawPrice = String(modalRes.formValues[2] ?? "");

  const validatedQty = validateIntegerText(rawQty, 1, chosenSlotMeta.amount, "Quantity");
  if (!validatedQty.valid) {
    player.sendMessage(`§c${validatedQty.error}`);
    return;
  }

  const validatedPrice = validateIntegerText(rawPrice, 1, 9999, "Price");
  if (!validatedPrice.valid) {
    player.sendMessage(`§c${validatedPrice.error}`);
    return;
  }

  const listingQty = validatedQty.value;
  const listingPrice = validatedPrice.value;

  // Confirmation dialog
  const itemName = chosenSlotMeta.nameTag || chosenSlotMeta.typeId;
  const confirm = new MessageFormData()
    .title("§6Confirm Listing")
    .body(
      `§eListing Summary:\n\n` +
      `§7Item: §f${itemName} x${listingQty}\n` +
      `§7Slot: §8${chosenSlotMeta.slot}\n` +
      `§7Price for Entire Lot: §6${listingPrice} coins\n\n` +
      `§fPlace this lot into Central Bank escrow?`
    )
    .button1("§aConfirm Listing")
    .button2("§cCancel");

  const confirmRes: MessageFormResponse = await confirm.show(player);
  if (confirmRes.selection !== 0) return;

  // CRITICAL RULE: REACQUIRE AFTER EVERY AWAIT
  // Call selectStack freshly immediately before synchronous engine.listLot!
  if (!player.isValid) return;
  if (!platform.bank.canMutate(player)) {
    player.sendMessage("§cListing failed: bank conditions changed.");
    return;
  }

  const freshStack = platform.inventory.selectStack(player.id, chosenSlotMeta.slot);
  if (!freshStack || freshStack.amount < listingQty) {
    player.sendMessage("§cListing failed: the selected item slot was moved or modified.");
    return;
  }

  const accountId = platform.account(player);
  const listRes = platform.engine.listLot(
    accountId,
    stall.stallId,
    freshStack,
    listingPrice,
    listingQty
  );

  if (!listRes.ok) {
    player.sendMessage(`§cListing failed: ${listRes.error.message}`);
    return;
  }

  platform.bank.refreshDisplays();
  player.sendMessage(
    `§a[Market Stall] Successfully listed §f${itemName} x${listingQty} §afor §6${listingPrice} coins§a!`
  );

  // Check Milestone #8 trigger!
  if (listRes.value.firstListingMilestonePending && milestonesCompanion) {
    milestonesCompanion.awardMilestone8(player, accountId);
  }
}

/**
 * Stall Renaming Flow
 */
async function handleOwnerRename(
  player: Player,
  stall: StallRecord,
  platform: EconomyPlatform
): Promise<void> {
  if (!player.isValid) return;

  const modal = new ModalFormData()
    .title("§eRename Market Stall")
    .textField("New Shop Name (max 24 characters):", "Stall name", {
      defaultValue: stall.displayName,
    })
    .submitButton("Update Name");

  const res: ModalFormResponse = await modal.show(player);
  if (res.canceled || !res.formValues) return;

  const sanitized = sanitizeDisplayName(String(res.formValues[0] ?? ""), 24);
  if (sanitized.length === 0) {
    player.sendMessage("§cStall name cannot be empty.");
    return;
  }

  // REACQUIRE AFTER AWAIT
  if (!player.isValid) return;
  if (!platform.bank.canMutate(player)) {
    player.sendMessage("§cRename failed: bank conditions changed.");
    return;
  }

  const accountId = platform.account(player);
  const renameRes = platform.engine.renameStall(accountId, stall.stallId, sanitized);
  if (!renameRes.ok) {
    player.sendMessage(`§cRename failed: ${renameRes.error.message}`);
    return;
  }

  platform.bank.refreshDisplays();
  player.sendMessage(`§a[Market Stall] Renamed stall to §f${sanitized}§a.`);
}

/**
 * Stall Abandonment Flow
 */
async function handleOwnerAbandon(
  player: Player,
  stall: StallRecord,
  platform: EconomyPlatform
): Promise<void> {
  if (!player.isValid) return;

  const confirm = new MessageFormData()
    .title("§c⚠ Abandon Market Stall")
    .body(
      `§cWarning: Abandoning your stall will relinquish your ownership immediately.\n\n` +
      `§7All ${stall.lotIds.length} active listing(s) will be closed.\n` +
      `§7Unsold goods will be returned to your inventory or recovery vault.\n\n` +
      `§fAre you sure you want to abandon this stall?`
    )
    .button1("§cAbandon Stall")
    .button2("§7Cancel");

  const res: MessageFormResponse = await confirm.show(player);
  if (res.selection !== 0) return;

  // REACQUIRE AFTER AWAIT
  if (!player.isValid) return;
  if (!platform.bank.canMutate(player)) {
    player.sendMessage("§cAbandon failed: bank conditions changed.");
    return;
  }

  const accountId = platform.account(player);
  const abandonRes = platform.engine.abandonStall(accountId, stall.stallId);
  if (!abandonRes.ok) {
    player.sendMessage(`§cAbandon failed: ${abandonRes.error.message}`);
    return;
  }

  platform.bank.refreshDisplays();
  player.sendMessage("§e[Market Stall] You have abandoned this market stall. Unsold goods have been safely returned.");
}

/**
 * Buyer Catalog & Purchase Flow
 */
async function handleBuyerMenu(
  player: Player,
  stall: StallRecord,
  platform: EconomyPlatform
): Promise<void> {
  if (!player.isValid) return;
  const ledger = platform.engine.getLedger();

  const lots: LotRecord[] = [];
  for (const lotId of stall.lotIds) {
    const lot = ledger.lots.get(lotId);
    if (lot && lot.status === "ACTIVE") {
      lots.push(lot);
    }
  }

  const ownerAccount = platform.engine.getAccount(stall.ownerAccountId);
  const ownerName = ownerAccount?.displayName || "Unknown Merchant";

  if (lots.length === 0) {
    await showNotice(
      player,
      `§6${stall.displayName}`,
      `§7Owner: §e${ownerName}\n\n§8(No items currently listed for sale in this stall)`
    );
    return;
  }

  const form = new ActionFormData()
    .title(`§6${stall.displayName}`)
    .body(`§7Merchant: §e${ownerName}\n§fSelect an item to purchase:`);

  for (const lot of lots) {
    const name = lot.itemPreview.nameTag || lot.itemPreview.typeId;
    form.button(`§f${name} x${lot.count}\n§6${lot.priceCoins} coins`, "textures/items/chest");
  }

  const res: ActionFormResponse = await form.show(player);
  if (res.canceled || res.selection === undefined) return;

  const chosenLot = lots[res.selection];
  if (!chosenLot) return;

  await handleBuyerPurchaseConfirmation(player, chosenLot, stall, platform);
}

/**
 * Purchase confirmation dialog for buyer.
 */
async function handleBuyerPurchaseConfirmation(
  player: Player,
  lot: LotRecord,
  stall: StallRecord,
  platform: EconomyPlatform
): Promise<void> {
  if (!player.isValid) return;

  const buyerAccountId = platform.account(player);
  const balRes = platform.engine.getBalance(buyerAccountId);
  const buyerCoins = balRes.ok ? balRes.value.coins : 0;

  const itemName = lot.itemPreview.nameTag || lot.itemPreview.typeId;
  let metadataSummary = "";

  if (lot.itemPreview.enchantmentsSummary && lot.itemPreview.enchantmentsSummary.length > 0) {
    metadataSummary += `\n§dEnchantments: §7${lot.itemPreview.enchantmentsSummary.join(", ")}`;
  }
  if (lot.itemPreview.damage !== undefined && lot.itemPreview.maxDamage) {
    metadataSummary += `\n§7Durability: §f${lot.itemPreview.maxDamage - lot.itemPreview.damage} / ${lot.itemPreview.maxDamage}`;
  }
  if (lot.itemPreview.lore && lot.itemPreview.lore.length > 0) {
    metadataSummary += `\n§7Lore: §o${lot.itemPreview.lore.join(" ")}§r`;
  }

  const confirm = new MessageFormData()
    .title("§6Confirm Purchase")
    .body(
      `§ePurchase Summary:\n\n` +
      `§7Item: §f${itemName} x${lot.count}${metadataSummary}\n\n` +
      `§7Total Price: §6${lot.priceCoins} coins\n` +
      `§7Your Balance: §6${buyerCoins} coins\n` +
      `§7Balance After: §6${buyerCoins - lot.priceCoins} coins\n\n` +
      `§fConfirm purchase?`
    )
    .button1("§aConfirm Purchase")
    .button2("§cCancel");

  const cRes: MessageFormResponse = await confirm.show(player);
  if (cRes.selection !== 0) return;

  // REACQUIRE AFTER AWAIT
  if (!player.isValid) return;
  if (!platform.bank.canMutate(player)) {
    player.sendMessage("§cPurchase failed: bank conditions changed.");
    return;
  }

  if (buyerCoins < lot.priceCoins) {
    player.sendMessage("§cPurchase failed: insufficient coin balance.");
    return;
  }

  // Execute buyLot with expectedRevision and expectedPrice checks
  const buyRes = platform.engine.buyLot(buyerAccountId, lot.lotId, {
    expectedRevision: lot.revision,
    expectedPrice: lot.priceCoins,
  });

  if (!buyRes.ok) {
    player.sendMessage(`§cPurchase failed: ${buyRes.error.message}`);
    return;
  }

  platform.bank.refreshDisplays();

  if (buyRes.value.quarantined) {
    player.sendMessage(
      `§e[Market Stall] Purchase successful! However, your inventory had insufficient space for the item, so it was placed in the Central Bank recovery vault (Recovery ID: §8${buyRes.value.recoveryId}§e).`
    );
  } else {
    player.sendMessage(
      `§a[Market Stall] Successfully purchased §f${itemName} x${buyRes.value.count} §afor §6${buyRes.value.priceCoins} coins§a!`
    );
  }
}

/**
 * Utility helper to display a simple notice message.
 */
async function showNotice(player: Player, title: string, body: string): Promise<void> {
  const form = new MessageFormData().title(title).body(body).button1("OK").button2("Close");
  await form.show(player);
}
