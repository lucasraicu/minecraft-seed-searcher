import {changeMenuInventory} from '../runtime/menu_inventory.js';
import {friendlyItemName,itemIcon} from './item_presentation.js';
import {withListingStock} from './listing_shelf_transaction.js';
import {openPackListing,openStockListing} from './market_owner_ui.js';
import {openShopCatalog} from './catalog_ui.js';
import {openRestockMenu} from './restock_ui.js';
import {openDisplaySamples} from './display_samples_ui.js';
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
import { world, type Player, type Block, type EntityInventoryComponent } from "@minecraft/server";
import { isPortableItem } from "./portable_items.js";
import { listingBlockReason } from "../core/listing_policy.js";
import { showMenu, showConfirm, tone, plain, truncate, paginate, type MenuButton } from "./ui/menu.js";
import type {
  EconomyPlatform,
  StallRecord,
  LotRecord,
} from "./types.js";
import {
  SessionManager,
  sanitizeDisplayName,
  validateIntegerText,
  isPlayerInProximity,
} from "./validation.js";
import type { ServerMilestonesCompanion } from "./advancements.js";
import { playTransactionSuccessFeedback,notifyMarketStorageFull } from "./transaction_feedback.js";
import { requireBankAccess } from './bank_access.js';

/**
 * Compares an original scanned ItemStack with a fresh ItemStack at listing confirmation.
 * Verifies observable properties: typeId, nameTag, amount, lore, durability damage,
 * canPlaceOn, canDestroy, and dynamic properties without relying on isStackableWith (which
 * returns false for unstackable items such as tools, books, maps, and weapons).
 *
 * NOTE ON UNOBSERVABLE PAYLOAD LIMITS:
 * Bedrock Scripting API ItemStacks do not expose raw unobservable NBT payloads (e.g. internal
 * potion effects or complex firework data). Comparison checks all SDK-accessible fields.
 */
function matchesOriginalItem(original: any, fresh: any): boolean {
  if (!original || !fresh) return false;
  try {
    const view = (item: any) => ({
      typeId: item.typeId, nameTag: item.nameTag, amount: item.amount,
      lore: item.getLore?.() ?? [],
      damage: item.getComponent?.("minecraft:durability")?.damage,
      enchantments: (item.getComponent?.("minecraft:enchantable")?.getEnchantments?.() ?? [])
        .map((e: any) => `${e.type.id}:${e.level}`).sort(),
      canPlaceOn: [...(item.getCanPlaceOn?.() ?? [])].sort(),
      canDestroy: [...(item.getCanDestroy?.() ?? [])].sort(),
      properties: [...(item.getDynamicPropertyIds?.() ?? [])].sort().map((id: string) => {
        const value = item.getDynamicProperty(id);
        return [id, typeof value === "object" && value !== null ? { x: value.x, y: value.y, z: value.z } : value];
      }),
    });
    if (JSON.stringify(view(original)) !== JSON.stringify(view(fresh))) return false;
    // Stackable items permit the engine's stronger opaque metadata comparison.
    if (original.isStackable === true && fresh.isStackable === true) return original.isStackableWith(fresh);
    return true;
  } catch { return false; }
}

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
  if (!requireBankAccess(player, platform)) return;

  const stallMeta = platform.bank.stallAt(block);
  if (!stallMeta) return;

  if (!SessionManager.acquire(player, "stall")) {
    player.sendMessage("§e[Market Stall] You already have an open menu.");
    return;
  }

  const playerId = player.id;
  try {
    const accountId = platform.account(player);
    const ledger = platform.engine.getLedger();
    const stall = ledger.stalls.get(stallMeta.id);

    if (!stall) {
      // Unclaimed stall
      if (!platform.bank.canMutate(player)) {
        await showNotice(
          player,
          "§cStall Inactive",
          "Market stall interactions are currently unavailable (bank maintenance, uncommissioned, or gateway paused)."
        );
        return;
      }
      if (platform.services) {
        player.sendMessage('§eVisit a bank teller → Server Card Services to open your stall and receive your storage column.');
        return;
      }
      await handleClaimFlow(player, stallMeta.id, stallMeta.location, platform);
    } else if (stall.ownerAccountId === accountId) {
      // Owner interaction
      await handleOwnerMenu(player, stall, stallMeta.location, platform, milestonesCompanion);
    } else {
      // Buyer interaction (allows readonly catalog browsing during maintenance)
      await handleBuyerMenu(player, stall, stallMeta.location, platform);
    }
  } finally {
    SessionManager.release(playerId);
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

  let draftName = `${player.name}'s Shop`;
  let sanitized = "";

  for (let attempt = 0; attempt < 5; attempt++) {
    const prompt = attempt > 0
      ? "§cStall name cannot be empty.\n§rEnter a display name for your new stall (max 24 characters):"
      : "Enter a display name for your new stall (max 24 characters):";

    const modal = new ModalFormData()
      .title("Claim Market Stall")
      .textField(prompt, "e.g. Diamond Emporium", { defaultValue: draftName })
      .submitButton("Confirm Claim");

    const res: ModalFormResponse = await modal.show(player);
    if (res.canceled || !res.formValues) return;

    const rawName = String(res.formValues[0] ?? "");
    draftName = rawName;
    sanitized = sanitizeDisplayName(rawName, 24);
    if (sanitized.length > 0) break;
    if (attempt === 4) {
      player.sendMessage("§cStall name cannot be empty.");
      return;
    }
  }

  // Confirmation
  const confirmRes = await showConfirm(player, {
    area: "Confirm Stall Claim", screen: '',
    lines: [`§eClaim Details:\n\n` +
      `§7Stall ID: §f${stallId}\n` +
      `§7Shop Name: §f${sanitized}\n` +
      `§7Owner: §f${player.name}\n` +
      `§7Claim Fee: §610 coins §7(5 listing capacity)\n\n` +
      `§fClaim this market stall?`],
    confirmLabel: "Claim Stall (10c)"
  });
  if (confirmRes !== 'confirmed') return;

  // REACQUIRE AFTER AWAIT
  if (!player.isValid) return;
  if (!isPlayerInProximity(player, location, 8)) {
    player.sendMessage("§cClaim failed: you moved too far from the market stall.");
    return;
  }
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
  player.sendMessage(`§a[Market Stall] Successfully claimed §f${sanitized}§a! Use the stall again to manage your listings.§r`);
}

/**
 * Owner Management Menu
 */
async function handleOwnerMenu(
  player: Player,
  stall: StallRecord,
  stallLocation: { dimension: string; x: number; y: number; z: number },
  platform: EconomyPlatform,
  milestonesCompanion?: ServerMilestonesCompanion
): Promise<void> {
  // Back on a sub-screen returns here; closing any window ends the flow.
  for (let step = 0; step < 20 && player.isValid; step++) {
    const ledger=platform.engine.getLedger();
    const currentStall=ledger.stalls.get(stall.stallId)??stall;
    const activeLotCount = currentStall.lotIds.filter(id=>ledger.lots.get(id)?.status === "ACTIVE").length;
    const account = platform.engine.getAccount(stall.ownerAccountId);
    const grossSales = account?.lifetimeSalesCoins ?? 0;
    const currentTier = currentStall.tier ?? 5;
    const maxLots=Math.min(currentTier,platform.engine.getConfig().maxLotsPerStall);
    const canUpgrade = currentTier < 20;
    const nextTier = currentTier === 5 ? 10 : 20;
    const upgradeCost = nextTier === 10 ? 10 : 20;

    const lockedCatalog = currentTier < 20 ? 'Needs 20 listing slots' : platform.isNativeCatalogQualified?.() === true ? undefined : 'Unavailable right now';
    const main = await showMenu(player, {
      area: 'Stall', screen: stall.displayName, exit: 'close',
      body: [`${tone('value', `${activeLotCount} of ${maxLots}`)} listing slots used.`, tone('muted', `Lifetime sales: ${grossSales} coins`)],
      buttons: [
        { id: 'listings', label: 'My listings', role: 'primary', detail: 'Reprice or remove items', icon: 'textures/items/book_written' },
        { id: 'list', label: 'List an item', detail: 'Sell from your inventory', icon: 'textures/items/emerald' },
        { id: 'preview', label: 'Preview as customer', detail: 'See what buyers see' },
        { id: 'settings', label: 'Stall settings', detail: 'Name, capacity, stock tools' },
      ],
    });
    if (main.kind !== 'selected' || main.id === 'exit') return;
    if (main.id === 'listings') { if (await handleOwnerListingsList(player, stall, stallLocation, platform) === 'back') continue; return; }
    if (main.id === 'list') return handleOwnerCreateListing(player, stall, stallLocation, platform, milestonesCompanion);
    if (main.id === 'preview') { await openShopCatalog(player, platform, stall, stallLocation, true); return; }

    type SettingsId = 'rename' | 'upgrade' | 'restock' | 'shelf' | 'pack' | 'abandon';
    const buttons: MenuButton<SettingsId>[] = [{ id: 'rename', label: 'Rename stall', icon: 'textures/items/sign' }];
    if (canUpgrade) buttons.push({ id: 'upgrade', label: `Upgrade to ${nextTier} slots`, detail: platform.services ? 'Buy at a teller' : `${upgradeCost} coins`, icon: 'textures/items/emerald' });
    if (platform.restock) buttons.push({ id: 'restock', label: 'Automatic restocking', detail: 'Templates and buffer stock', icon: 'textures/blocks/chest_front' });
    if (platform.shelfDisplays) buttons.push({ id: 'shelf', label: 'Listing shelf', detail: 'Display stock, return samples', icon: 'textures/blocks/planks_birch' });
    buttons.push({ id: 'pack', label: 'Pack listings', detail: lockedCatalog ?? 'One price for mixed items' });
    buttons.push({ id: 'abandon', label: 'Abandon stall', role: 'destructive', detail: 'Close shop, return goods' });
    const settings = await showMenu(player, { area: 'Stall', screen: 'Settings', buttons });
    if (settings.kind !== 'selected') return;
    if (settings.id === 'exit') continue; // Back returns to the stall menu
    switch (settings.id) {
      case 'rename': return handleOwnerRename(player, stall, stallLocation, platform);
      case 'upgrade':
        if (platform.services) { player.sendMessage('§eBuy listing upgrades at a bank teller → Server Card Services.§r'); return; }
        return handleOwnerUpgradeCapacity(player, stall, stallLocation, platform, nextTier, upgradeCost);
      case 'restock': await openRestockMenu(player, platform, stall); return;
      case 'shelf': await openDisplaySamples(player, platform, stall); return;
      case 'pack': await openPackListing(player, platform, stall, stallLocation, milestonesCompanion); return;
      case 'abandon': return handleOwnerAbandon(player, stall, stallLocation, platform);
    }
  }
}

async function handleOwnerUpgradeCapacity(
  player: Player,
  stall: StallRecord,
  stallLocation: { dimension: string; x: number; y: number; z: number },
  platform: EconomyPlatform,
  nextTier: number,
  cost: number
): Promise<void> {
  if (!player.isValid) return;
  if (!requireBankAccess(player, platform)) return;
  if (!isPlayerInProximity(player, stallLocation, 8)) {
    player.sendMessage("§cUpgrade failed: you moved too far from the market stall.");
    return;
  }
  if (!platform.bank.canMutate(player)) {
    player.sendMessage("§cUpgrade failed: bank conditions changed.");
    return;
  }

  const initialAccountId = platform.account(player);
  if (initialAccountId !== stall.ownerAccountId) {
    player.sendMessage("§cUpgrade failed: only the stall owner can upgrade listing capacity.");
    return;
  }

  const account = platform.engine.getAccount(initialAccountId);
  if (!account || account.coins < cost) {
    player.sendMessage(`§cInsufficient coins: Upgrading to ${nextTier} lots costs ${cost} coins, but you only have ${account?.coins ?? 0} coins.`);
    return;
  }

  const currentStallRevision = stall.revision;
  const currentStallTier = stall.tier ?? 5;
  const quotedTier = nextTier;
  const quotedCost = cost;
  const requestNonce = String((account.lastUpgradeSequence ?? 0) + 1);

  const res = await showConfirm(player, {
    area: "Confirm Capacity Upgrade", screen: '',
    lines: [`§eUpgrade Stall Listing Capacity\n\n` +
      `§7Current Capacity: §f${currentStallTier} lots\n` +
      `§7Upgraded Capacity: §a${quotedTier} lots\n` +
      `§7Upgrade Fee: §6${quotedCost} coins\n\n` +
      `§fDeduct ${quotedCost} coins from your central bank balance to upgrade?`],
    confirmLabel: `Upgrade (${quotedCost}c)`
  });
  if (res !== 'confirmed' || !player.isValid) return;

  // REACQUIRE AFTER AWAIT
  if (!isPlayerInProximity(player, stallLocation, 8)) {
    player.sendMessage("§cUpgrade failed: you moved too far from the market stall.");
    return;
  }
  if (!platform.bank.canMutate(player)) {
    player.sendMessage("§cUpgrade failed: bank conditions changed.");
    return;
  }

  const freshAccountId = platform.account(player);
  if (freshAccountId !== stall.ownerAccountId) {
    player.sendMessage("§cUpgrade failed: authenticated player account changed.");
    return;
  }

  if (!requireBankAccess(player, platform)) {
    player.sendMessage("§cUpgrade failed: server card or access revoked.");
    return;
  }

  const freshAccount = platform.engine.getAccount(freshAccountId);
  if (!freshAccount || freshAccount.coins < quotedCost) {
    player.sendMessage(`§cUpgrade failed: insufficient coins.`);
    return;
  }

  const upgradeRes = platform.engine.upgradeStall(freshAccountId, stall.stallId, {
    expectedTier: quotedTier,
    expectedRevision: currentStallRevision,
    expectedCost: quotedCost,
    requestId: requestNonce,
  });

  if (!upgradeRes.ok) {
    player.sendMessage(`§cUpgrade failed: ${upgradeRes.error.message}`);
    return;
  }

  platform.bank.refreshDisplays();
  player.sendMessage(`§a[Market Stall] Successfully upgraded stall capacity to §f${upgradeRes.value.newTier}§a lots!`);
  world.sendMessage(`${tone('success','[Market]')} ${plain(player.name)} upgraded their stall to ${tone('value',`${upgradeRes.value.newTier} lots`)}.`);
}

/**
 * Displays active listings for the stall owner to reprice or delist.
 */
async function handleOwnerListingsList(
  player: Player,
  stall: StallRecord,
  stallLocation: { dimension: string; x: number; y: number; z: number },
  platform: EconomyPlatform
): Promise<'back' | void> {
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
    await showNotice(player, "Stall · My listings", "Nothing is listed yet. Use List an item to start selling.");
    return;
  }

  let page = 0, selectedLot: LotRecord | undefined;
  for (let step = 0; step < 50 && !selectedLot; step++) {
    const view = paginate(lots, page); page = view.page;
    const res = await showMenu(player, {
      area: 'Stall', screen: 'My listings', pager: { page: view.page, pages: view.pages },
      body: ['Choose a listing to reprice or remove it.'],
      summary: { caption: stall.displayName, headline: `${lots.length} ${lots.length === 1 ? 'listing' : 'listings'}`, note: 'Choose a listing to reprice or remove it.' },
      buttons: view.items.map(lot => ({ id: lot.lotId, icon: itemIcon(lot.itemPreview.typeId),
        label: `${plain(lot.itemPreview.nameTag || friendlyItemName(lot.itemPreview.typeId))} ×${lot.count}`,
        detail: `${lot.priceCoins} coins` })),
    });
    if (res.kind !== 'selected') return;
    if (res.id === 'exit') return 'back';
    if (res.id === 'previous') { page--; continue; }
    if (res.id === 'next') { page++; continue; }
    selectedLot = lots.find(lot => lot.lotId === res.id);
  }
  if (!selectedLot) return;

  await handleLotOptions(player, selectedLot, stall, stallLocation, platform);
}

/**
 * Owner options for a specific listing: Reprice or Delist.
 */
async function handleLotOptions(
  player: Player,
  lot: LotRecord,
  stall: StallRecord,
  stallLocation: { dimension: string; x: number; y: number; z: number },
  platform: EconomyPlatform
): Promise<void> {
  if (!player.isValid) return;
  const stockSession=SessionManager.token(player);
  const itemName = lot.itemPreview.nameTag || friendlyItemName(lot.itemPreview.typeId);

  const res=await showMenu(player,{area:'Listing',screen:itemName,body:[itemName+' x'+lot.count,`Current price: ${lot.priceCoins} coins`],
    buttons:[{id:'reprice',label:'Reprice lot',detail:'Change the coin price',icon:'textures/items/gold_ingot'},
      {id:'delist',label:'Delist lot',detail:'Return the item to your inventory',role:'destructive',icon:'textures/ui/cancel'}]});
  if(res.kind!=='selected')return;
  if(res.id==='reprice'){
    // Reprice
    let draftPrice = String(lot.priceCoins);
    let validatedPrice: ReturnType<typeof validateIntegerText> = { valid: false, error: "" };

    for (let attempt = 0; attempt < 5; attempt++) {
      const prompt = validatedPrice.error
        ? `§c${validatedPrice.error}\n§rEnter new integer price (1–9999 coins for entire lot of ${lot.count} items):`
        : `Enter new integer price (1–9999 coins for entire lot of ${lot.count} items):`;

      const modal = new ModalFormData()
        .title("Reprice Lot")
        .textField(prompt, "1–9999", { defaultValue: draftPrice })
        .submitButton("Confirm New Price");

      const modalRes: ModalFormResponse = await modal.show(player);
      if (modalRes.canceled || !modalRes.formValues) return;

      const rawPrice = String(modalRes.formValues[0] ?? "");
      draftPrice = rawPrice;
      validatedPrice = validateIntegerText(rawPrice, 1, 9999, "Price");
      if (validatedPrice.valid) break;
      if (attempt === 4) {
        player.sendMessage(`§c${validatedPrice.error}`);
        return;
      }
    }

    if (!validatedPrice.valid) return;
    const cRes = await showConfirm(player, {
      area: "Confirm Reprice", screen: '',
      lines: [`§7Item: §f${itemName} x${lot.count}\n` +
        `§7Old Price: §6${lot.priceCoins} coins (whole lot)\n` +
        `§7New Price: §6${validatedPrice.value} coins (whole lot)\n\n` +
        `§fConfirm price update?`],
      confirmLabel: "Update Price"
    });
    if (cRes !== 'confirmed') return;

    // REACQUIRE AFTER AWAIT
    if (!player.isValid) return;
    if (!isPlayerInProximity(player, stallLocation, 8)) {
      player.sendMessage("§cReprice failed: you moved too far from the market stall.");
      return;
    }
    if (!platform.bank.canMutate(player)) {
      player.sendMessage("§cReprice failed: bank conditions changed.");
      return;
    }

    const accountId = platform.account(player);
    const restockTemplate=platform.restock?.templates().find(template=>template.currentLotId===lot.lotId&&template.owner===accountId);
    if(restockTemplate&&platform.restock){
      if(!requireBankAccess(player,platform))return;
      try{
        await withListingStock(platform,stall.stallId,()=>{if(!SessionManager.isCurrent(player,stockSession)||!player.isValid||platform.account(player)!==accountId||!platform.bank.canMutate(player)||!isPlayerInProximity(player,stallLocation,8)||!requireBankAccess(player,platform))throw Error('Shop access changed during stock recall');},()=>platform.restock!.reprice(accountId,restockTemplate.id,restockTemplate.revision,lot.revision,validatedPrice.value,platform.restock!.gateway.nextSequence(`restock_price:${accountId}`),Date.now()));
        platform.bank.refreshDisplays();player.sendMessage(`§aListing and future restock bundles repriced to ${validatedPrice.value} coins.`);
      }catch(error){player.sendMessage(`§cReprice: ${String(error)}`);}
      return;
    }
    const repriceRes = await withListingStock(platform,stall.stallId,()=>{if(!SessionManager.isCurrent(player,stockSession)||!player.isValid||platform.account(player)!==accountId||!platform.bank.canMutate(player)||!isPlayerInProximity(player,stallLocation,8)||!requireBankAccess(player,platform))throw Error('Shop session changed during stock recall');},()=>platform.engine.repriceLot(
      accountId,
      lot.lotId,
      validatedPrice.value,
      lot.revision
    ));

    if (!repriceRes.ok) {
      player.sendMessage(`§cReprice failed: ${repriceRes.error.message}`);
      return;
    }

    platform.bank.refreshDisplays();
    player.sendMessage(`§a[Market Stall] Lot repriced to §6${validatedPrice.value} coins§a.`);
  } else if (res.id === 'delist') {
    // Delist
    const cRes = await showConfirm(player, {
      area: "Confirm Delist", screen: '',
      lines: [`§7Item: §f${itemName} x${lot.count}\n` +
        `§7Price: §6${lot.priceCoins} coins\n\n` +
        `§fDelist this lot and return the items to your inventory?`],
      confirmLabel: "Delist Lot", destructive: true
    });
    if (cRes !== 'confirmed') return;

    // REACQUIRE AFTER AWAIT
    if (!player.isValid) return;
    if (!isPlayerInProximity(player, stallLocation, 8)) {
      player.sendMessage("§cDelist failed: you moved too far from the market stall.");
      return;
    }
    if (!platform.bank.canMutate(player)) {
      player.sendMessage("§cDelist failed: bank conditions changed.");
      return;
    }

    const accountId = platform.account(player);
    const delistRes = await changeMenuInventory(player, afterTransfer => withListingStock(
      platform,
      stall.stallId,
      () => {
        if (!SessionManager.isCurrent(player, stockSession) || !player.isValid ||
            platform.account(player) !== accountId || !platform.bank.canMutate(player) ||
            !isPlayerInProximity(player, stallLocation, 8) || !requireBankAccess(player, platform)) {
          throw Error('Shop session changed during stock recall');
        }
      },
      () => {
        try {
          return platform.engine.delistLot(accountId, lot.lotId, lot.revision);
        } finally {
          afterTransfer();
        }
      }
    ));
    if (!delistRes.ok) {
      player.sendMessage(`§cDelist failed: ${delistRes.error.message}`);
      return;
    }

    platform.bank.refreshDisplays();
    player.sendMessage(delistRes.value.recoveryId?`§a[Market Stall] Pack delisted. Collect its ${delistRes.value.queuedCount} original items from Item Recovery at a teller.`:`§a[Market Stall] Lot delisted. Returned §f${delistRes.value.returnedCount} items§a.`);
  }
}

/**
 * Listing a new lot from the owner's inventory.
 */
async function handleOwnerCreateListing(
  player: Player,
  stall: StallRecord,
  stallLocation: { dimension: string; x: number; y: number; z: number },
  platform: EconomyPlatform,
  milestonesCompanion?: ServerMilestonesCompanion
): Promise<void> {
  if (!player.isValid) return;
  if(platform.engine.getConfig().storageBackend==='cow'){await openStockListing(player,platform,stall,stallLocation,milestonesCompanion);return;}

  const token = SessionManager.token(player);
  const accountId = platform.account(player);
  const ledger = platform.engine.getLedger();
  const currentStall = ledger.stalls.get(stall.stallId) ?? stall;
  let activeLotCount = 0;
  for (const lotId of currentStall.lotIds) {
    const lot = ledger.lots.get(lotId);
    if (lot && lot.status === "ACTIVE") {
      activeLotCount++;
    }
  }

  const maxLots = Math.min(currentStall.tier ?? 5,platform.engine.getConfig().maxLotsPerStall);

  if (activeLotCount >= maxLots) {
    await showNotice(
      player,
      "§cListing Limit Reached",
      `This stall already has the maximum of ${maxLots} active listings.`
    );
    return;
  }

  let draftQty = "1";
  let draftPrice = "10";
  let trackedItemOriginal: any = null;
  let trackedSlot = -1;
  let inlineError = "";

  for (let attempt = 0; attempt < 5; attempt++) {
    const invComp = player.getComponent("minecraft:inventory") as EntityInventoryComponent | undefined;
    if (!invComp || !invComp.container) {
      player.sendMessage("§cUnable to access player inventory.");
      return;
    }

    const container = invComp.container;
    const eligibleSlots: {
      slot: number;
      typeId: string;
      nameTag?: string;
      amount: number;
      originalItem: any;
    }[] = [];

    for (let slot = 0; slot < container.size; slot++) {
      const item = container.getItem(slot);
      if (item && !isPortableItem(item) && !listingBlockReason(item.typeId)) {
        const cloned = typeof (item as any).clone === "function" ? (item as any).clone() : item;
        eligibleSlots.push({
          slot,
          typeId: item.typeId,
          nameTag: item.nameTag,
          amount: item.amount,
          originalItem: cloned,
        });
      }
    }

    if (eligibleSlots.length === 0) {
      await showNotice(player, "§cNo Items", "You do not have any eligible items in your inventory to sell.");
      return;
    }

    let defaultIndex = 0;
    if (trackedItemOriginal !== null) {
      const sameSlotIdx = eligibleSlots.findIndex(
        (s) => s.slot === trackedSlot && matchesOriginalItem(trackedItemOriginal, s.originalItem)
      );
      if (sameSlotIdx !== -1) {
        defaultIndex = sameSlotIdx;
      } else {
        const fallbackIdx = eligibleSlots.findIndex((s) => matchesOriginalItem(trackedItemOriginal, s.originalItem));
        if (fallbackIdx !== -1) {
          defaultIndex = fallbackIdx;
        } else if (inlineError) {
          player.sendMessage("§cThe selected item changed. Open a new listing to select it again; no items were removed.");
          return;
        }
      }
    }

    const slotOptions = eligibleSlots.map(
      (s) => `Slot ${s.slot}: ${s.nameTag || friendlyItemName(s.typeId)} (x${s.amount})`
    );

    const prompt = inlineError ? `§c${inlineError}\n§rSelect item from inventory:` : "Select item from inventory:";

    const modal = new ModalFormData()
      .title("List Item For Sale")
      .dropdown(prompt, slotOptions, { defaultValueIndex: Math.min(defaultIndex, slotOptions.length - 1) })
      .textField("Quantity to sell (1 to stack count):", "1", { defaultValue: draftQty })
      .textField("Total price for the entire lot (1–9999 coins):", "10", { defaultValue: draftPrice })
      .submitButton("Review Listing");

    const modalRes: ModalFormResponse = await modal.show(player);
    if (modalRes.canceled || !modalRes.formValues) return;

    const selectedIndex = typeof modalRes.formValues[0] === "number" ? modalRes.formValues[0] : 0;
    const chosenSlotMeta = eligibleSlots[selectedIndex];
    if (!chosenSlotMeta) return;

    const rawQty = String(modalRes.formValues[1] ?? "");
    const rawPrice = String(modalRes.formValues[2] ?? "");
    draftQty = rawQty;
    draftPrice = rawPrice;
    trackedItemOriginal = chosenSlotMeta.originalItem;
    trackedSlot = chosenSlotMeta.slot;

    const validatedQty = validateIntegerText(rawQty, 1, chosenSlotMeta.amount, "Quantity");
    if (!validatedQty.valid) {
      inlineError = validatedQty.error;
      continue;
    }

    const validatedPrice = validateIntegerText(rawPrice, 1, 9999, "Price");
    if (!validatedPrice.valid) {
      inlineError = validatedPrice.error;
      continue;
    }

    const listingQty = validatedQty.value;
    const listingPrice = validatedPrice.value;

    // Confirmation dialog
    const itemName = chosenSlotMeta.nameTag || friendlyItemName(chosenSlotMeta.typeId);
    const confirmRes = await showConfirm(player, {
      area: "Confirm Listing", screen: '',
      lines: [`§eListing Summary:\n\n` +
        `§7Item: §f${itemName} x${listingQty}\n` +
        `§7Slot: §7${chosenSlotMeta.slot}\n` +
        `§7Price for Entire Lot: §6${listingPrice} coins (whole lot)\n\n` +
        `§fPlace this lot into Central Bank escrow?`],
      confirmLabel: "Confirm Listing"
    });
    if (confirmRes !== 'confirmed') return;

    // CRITICAL RULE: REACQUIRE AFTER EVERY AWAIT
    if (!player.isValid) return;
    if (!isPlayerInProximity(player, stallLocation, 8)) {
      player.sendMessage("§cListing failed: you moved too far from the market stall.");
      return;
    }
    if (!platform.bank.canMutate(player)) {
      player.sendMessage("§cListing failed: bank conditions changed.");
      return;
    }

    const listRes = await changeMenuInventory(player, () => {
      if (!SessionManager.isCurrent(player, token) || platform.account(player) !== accountId ||
          !isPlayerInProximity(player, stallLocation, 8) || !platform.bank.canMutate(player)) return undefined;
      const freshStack = platform.inventory.selectStack(accountId, chosenSlotMeta.slot);
      if (!freshStack || !matchesOriginalItem(chosenSlotMeta.originalItem, freshStack) || freshStack.amount < listingQty) {
        player.sendMessage("§cListing failed: the selected item slot was moved or modified.");
        return undefined;
      }
      return platform.engine.listLot(accountId, stall.stallId, freshStack, listingPrice, listingQty);
    });
    if (!listRes) return;
    if (!listRes.ok) {
      player.sendMessage(`§cListing failed: ${listRes.error.message}`);
      return;
    }

    platform.bank.refreshDisplays();
    player.sendMessage(
      `§a[Market Stall] Successfully listed §f${itemName} x${listingQty} §afor §6${listingPrice} coins (whole lot)§a!`
    );

    notifyMarketStorageFull(player,platform,accountId);

    // Check Milestone #8 trigger!
    if (listRes.value.firstListingMilestonePending && milestonesCompanion) {
      milestonesCompanion.awardMilestone8(player, accountId);
    }
    return;
  }
}

/**
 * Stall Renaming Flow
 */
async function handleOwnerRename(
  player: Player,
  stall: StallRecord,
  stallLocation: { dimension: string; x: number; y: number; z: number },
  platform: EconomyPlatform
): Promise<void> {
  if (!player.isValid) return;
  const stockSession=SessionManager.token(player);

  let draftName = stall.displayName;
  let sanitized = "";

  for (let attempt = 0; attempt < 5; attempt++) {
    const prompt = attempt > 0
      ? "§cStall name cannot be empty.\n§rNew Shop Name (max 24 characters):"
      : "New Shop Name (max 24 characters):";

    const modal = new ModalFormData()
      .title("Rename Market Stall")
      .textField(prompt, "Stall name", { defaultValue: draftName })
      .submitButton("Update Name");

    const res: ModalFormResponse = await modal.show(player);
    if (res.canceled || !res.formValues) return;

    const rawName = String(res.formValues[0] ?? "");
    draftName = rawName;
    sanitized = sanitizeDisplayName(rawName, 24);
    if (sanitized.length > 0) break;
    if (attempt === 4) {
      player.sendMessage("§cStall name cannot be empty.");
      return;
    }
  }

  // REACQUIRE AFTER AWAIT
  if (!player.isValid) return;
  if (!isPlayerInProximity(player, stallLocation, 8)) {
    player.sendMessage("§cRename failed: you moved too far from the market stall.");
    return;
  }
  if (!platform.bank.canMutate(player)) {
    player.sendMessage("§cRename failed: bank conditions changed.");
    return;
  }

  const accountId = platform.account(player);
  const renameRes = await withListingStock(platform,stall.stallId,()=>{if(!SessionManager.isCurrent(player,stockSession)||!player.isValid||platform.account(player)!==accountId||!platform.bank.canMutate(player)||!isPlayerInProximity(player,stallLocation,8)||!requireBankAccess(player,platform))throw Error('Shop access changed during stock recall');},()=>platform.engine.renameStall(accountId, stall.stallId, sanitized));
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
  stallLocation: { dimension: string; x: number; y: number; z: number },
  platform: EconomyPlatform
): Promise<void> {
  if (!player.isValid) return;
  const stockSession=SessionManager.token(player);

  const res = await showConfirm(player, {
    area: "⚠ Abandon Market Stall", screen: '',
    lines: [`§cClose this market stall? Ownership is released after all stored goods and recovery are resolved.\n\n` +
      `§7All ${stall.lotIds.length} active listing(s) will be closed.\n` +
      `§7Unsold goods will be returned to your inventory or recovery vault.\n\n` +
      (platform.shelfDisplays?'§7Real display samples must return first. Keep room for the entire set; an unresolved transfer keeps this stall owned.\n\n':'')+
      `§fAre you sure you want to abandon this stall?`],
    confirmLabel: "Abandon Stall", destructive: true
  });
  if (res !== 'confirmed') return;

  // REACQUIRE AFTER AWAIT
  if (!player.isValid) return;
  if (!isPlayerInProximity(player, stallLocation, 8)) {
    player.sendMessage("§cAbandon failed: you moved too far from the market stall.");
    return;
  }
  if (!platform.bank.canMutate(player)) {
    player.sendMessage("§cAbandon failed: bank conditions changed.");
    return;
  }

  const accountId = platform.account(player);
  if(platform.shelfDisplays){
    try{
      const samples=platform.shelfDisplays.snapshot(stall.stallId);
      if(samples.samples.length||samples.status!=='READY'||samples.pending)await changeMenuInventory(player,()=>{
        if(!SessionManager.isCurrent(player,stockSession)||platform.account(player)!==accountId||
           !platform.bank.canMutate(player)||!isPlayerInProximity(player,stallLocation,8)||
           platform.engine.getLedger().stalls.get(stall.stallId)?.ownerAccountId!==accountId)throw Error('Shop session changed');
        return platform.shelfDisplays!.returnAll(stall.stallId,player);
      });
      platform.shelfDisplays.releaseEmptyBuffers(stall.stallId);
    }catch(error){player.sendMessage(`§eReturn the saved display samples before closing: ${String(error)}`);return;}
  }
  const abandonRes = await changeMenuInventory(player, () => withListingStock(platform,stall.stallId,()=>{if(!SessionManager.isCurrent(player,stockSession)||!player.isValid||platform.account(player)!==accountId||!platform.bank.canMutate(player)||!isPlayerInProximity(player,stallLocation,8))throw Error('Shop session changed during stock recall');},()=>platform.engine.abandonStall(accountId, stall.stallId)));
  if (!abandonRes.ok) {
    player.sendMessage(`§cAbandon failed: ${abandonRes.error.message}`);
    return;
  }

  platform.stallSelection?.reconcile();
  platform.bank.refreshDisplays();
  player.sendMessage("§e[Market Stall] You have abandoned this market stall. Unsold goods have been safely returned.");
}

/**
 * Buyer Catalog & Purchase Flow
 */
async function handleBuyerMenu(
  player: Player,
  stall: StallRecord,
  stallLocation: { dimension: string; x: number; y: number; z: number },
  platform: EconomyPlatform
): Promise<void> {
  if (!player.isValid) return;
  if(platform.isNativeCatalogQualified?.()===true||stall.lotIds.some(id=>platform.engine.getLedger().lots.get(id)?.catalog)){await openShopCatalog(player,platform,stall,stallLocation);return;}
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
    await showNotice(player, `Stall · ${plain(stall.displayName)}`, `Sold by ${plain(ownerName)}.\nNothing is for sale right now.`);
    return;
  }

  const balance = platform.engine.getBalance(platform.account(player));
  const coins = balance.ok ? balance.value.coins : undefined;
  let page = 0, chosenLot: LotRecord | undefined;
  for (let step = 0; step < 50 && !chosenLot; step++) {
    const view = paginate(lots, page); page = view.page;
    const res = await showMenu(player, {
      area: 'Stall', screen: stall.displayName, exit: 'close', pager: { page: view.page, pages: view.pages },
      body: [`Sold by ${tone('value', plain(ownerName))}.`, ...(coins === undefined ? [] : [tone('muted', `Your balance: ${coins} coins`)])],
      summary: { caption: 'Seller', headline: ownerName, note: coins === undefined ? 'Each price buys the quantity shown.' : `Your balance: ${coins} coins` },
      buttons: view.items.map(lot => ({ id: lot.lotId, icon: itemIcon(lot.itemPreview.typeId),
        label: `${plain(lot.itemPreview.nameTag || friendlyItemName(lot.itemPreview.typeId))} ×${lot.count}`,
        detail: `${lot.priceCoins} coins${coins !== undefined && coins < lot.priceCoins ? ' · not enough coins' : ''}` })),
    });
    if (res.kind !== 'selected' || res.id === 'exit') return;
    if (res.id === 'previous') { page--; continue; }
    if (res.id === 'next') { page++; continue; }
    chosenLot = lots.find(lot => lot.lotId === res.id);
  }
  if (!chosenLot) return;

  await handleBuyerPurchaseConfirmation(player, chosenLot, stall, stallLocation, platform);
}

/**
 * Purchase confirmation dialog for buyer.
 */
async function handleBuyerPurchaseConfirmation(
  player: Player,
  lot: LotRecord,
  stall: StallRecord,
  stallLocation: { dimension: string; x: number; y: number; z: number },
  platform: EconomyPlatform
): Promise<void> {
  if (!player.isValid) return;

  const token = SessionManager.token(player);
  const expectedRevision = lot.revision;
  const expectedPrice = lot.priceCoins;
  const buyerAccountId = platform.account(player);
  if (buyerAccountId === stall.ownerAccountId) {
    player.sendMessage("§cPurchase failed: you cannot purchase items from your own stall.");
    return;
  }

  const balRes = platform.engine.getBalance(buyerAccountId);
  if (!balRes.ok) { player.sendMessage(`§cAccount unavailable: ${balRes.error.message}`); return; }
  const buyerCoins = balRes.value.coins;

  if (buyerCoins < lot.priceCoins) {
    player.sendMessage(
      `§cPurchase unavailable: insufficient coin balance (price: §6${lot.priceCoins} coins§c, balance: §6${buyerCoins} coins§c).`
    );
    return;
  }

  const itemName = plain(lot.itemPreview.nameTag || friendlyItemName(lot.itemPreview.typeId));
  const details: string[] = [];
  if (lot.itemPreview.enchantmentsSummary && lot.itemPreview.enchantmentsSummary.length > 0)
    details.push(`Enchantments: ${lot.itemPreview.enchantmentsSummary.map(e => friendlyItemName(e.replace(/:(\d+)$/, ' $1'))).join(', ')}`);
  if (lot.itemPreview.damage !== undefined && lot.itemPreview.maxDamage)
    details.push(`Durability: ${lot.itemPreview.maxDamage - lot.itemPreview.damage} / ${lot.itemPreview.maxDamage}`);
  if (lot.itemPreview.lore && lot.itemPreview.lore.length > 0)
    details.push(`Lore: ${truncate(plain(lot.itemPreview.lore.join(' ')), 60)}`);

  const decision = await showConfirm(player, {
    area: 'Stall', screen: 'Confirm purchase', confirmLabel: `Buy for ${lot.priceCoins} coins`,
    lines: [
      `Buy ${tone('value', `${itemName} ×${lot.count}`)} from ${plain(stall.displayName)}?`,
      ...details.map(line => tone('muted', line)),
      `Price: ${tone('value', `${lot.priceCoins} coins`)} for the whole lot`,
      `Your balance after: ${tone('value', `${buyerCoins - lot.priceCoins} coins`)}`,
    ],
  });
  if (decision !== 'confirmed') return;

  // REACQUIRE AFTER AWAIT
  if (!player.isValid) return;
  if (!isPlayerInProximity(player, stallLocation, 8)) {
    player.sendMessage("§cPurchase failed: you moved too far from the market stall.");
    return;
  }
  if (!platform.bank.canMutate(player)) {
    player.sendMessage("§cPurchase failed: bank conditions changed.");
    return;
  }

  const ledger = platform.engine.getLedger();
  const currentLot = ledger.lots.get(lot.lotId);
  if (!currentLot || currentLot.status !== "ACTIVE" || currentLot.stallId !== stall.stallId) {
    player.sendMessage("§cPurchase failed: this lot is no longer available.");
    return;
  }

  const freshBuyerAccountId = platform.account(player);
  if (freshBuyerAccountId === stall.ownerAccountId) {
    player.sendMessage("§cPurchase failed: you cannot purchase items from your own stall.");
    return;
  }

  const freshBalRes = platform.engine.getBalance(freshBuyerAccountId);
  if (!freshBalRes.ok) { player.sendMessage(`§cAccount unavailable: ${freshBalRes.error.message}`); return; }
  const freshBuyerCoins = freshBalRes.value.coins;
  if (freshBuyerCoins < currentLot.priceCoins) {
    player.sendMessage("§cPurchase failed: insufficient coin balance.");
    return;
  }

  // Execute buyLot with expectedRevision and expectedPrice checks
  const buyRes = await changeMenuInventory(player, () => {
    if (!SessionManager.isCurrent(player, token) || platform.account(player) !== buyerAccountId ||
        !platform.bank.canMutate(player) || !isPlayerInProximity(player, stallLocation, 8)) return undefined;
    return platform.engine.buyLot(buyerAccountId, lot.lotId, { expectedRevision, expectedPrice });
  });
  if (!buyRes) return;
  if (!buyRes.ok) {
    player.sendMessage(`§cPurchase failed: ${buyRes.error.message}`);
    return;
  }

  platform.bank.refreshDisplays();

  if (buyRes.value.quarantined) {
    player.sendMessage(
      `§e[Market Stall] Purchase successful! However, your inventory had insufficient space for the item, so it was placed in the Central Bank recovery vault (Recovery ID: §7${buyRes.value.recoveryId}§e).`
    );
  } else {
    playTransactionSuccessFeedback(player, platform, {
      opId: buyRes.value.opId,
      buyerAccountId: buyRes.value.buyerAccountId ?? freshBuyerAccountId,
    }, { sound: "random.orb" });
    player.sendMessage(
      `§a[Market Stall] Successfully purchased §f${itemName} x${buyRes.value.count} §afor §6${buyRes.value.priceCoins} coins§a!`
    );
  }
}

/**
 * Utility helper to display a simple notice message.
 */
async function showNotice(player: Player, title: string, body: string): Promise<void> {
  await showMenu(player,{area:title,body:[body],buttons:[],exit:'close'});
}
