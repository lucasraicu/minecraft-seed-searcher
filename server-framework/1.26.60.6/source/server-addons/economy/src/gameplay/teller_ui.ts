import {menuLabels} from './ui/menu_labels.js';
import {showConfirm,buildConfirm} from './ui/menu.js';
import {communityLinks,openCommunityLink,type CommunityLink} from './community_links.js';
import {openReadyToCollect} from './ready_to_collect.js';
import {changeMenuInventory} from '../runtime/menu_inventory.js';
import {openTemplateShop} from './template_shop_ui.js';
/**
 * Central Bank & Player Economy — Teller Menus & Interactions
 * Implements deposit, withdrawal, server card issuing,
 * and recovery claims with strict session lifecycle and proximity checks.
 */

import {
  ActionFormData,
  MessageFormData,
  ModalFormData,
  type ActionFormResponse,
  type MessageFormResponse,
  type ModalFormResponse,
} from "@minecraft/server-ui";
import { ItemStack, type Player } from "@minecraft/server";
import type { EconomyPlatform, QuarantineRecord } from "./types.js";
import {
  SessionManager,
  isPlayerInProximity,
  validateIntegerText,
} from "./validation.js";
import { protectPortableItem } from "./portable_items.js";
import { showMenu, tone } from "./ui/menu.js";
import { playTransactionSuccessFeedback } from "./transaction_feedback.js";
import { BANK_CARD_OWNER_PROPERTY, bindUnboundBankCards, hasAccountBankCard } from './bank_access.js';
import { handleTransferFlow } from './transfers_ui.js';
import { openPlayerServicesMenu } from './player_services_ui.js';
import { showCapturedSaleNotice } from './sale_notices.js';

// Per-player server card issue cooldown tracking (60s)
const cardIssueCooldowns = new Map<string, number>();
const CARD_COOLDOWN_MS = 60_000;

const MAX_TELLER_ITERATIONS = 50;

/**
 * Main entry point for teller interaction.
 * Triggered when a player interacts with the persistent teller entity.
 */
export async function openTellerMenu(
  player: Player,
  platform: EconomyPlatform,
  initial?: 'earnings' | 'recover'
): Promise<void> {
  if (!player.isValid) return;

  if (!SessionManager.acquire(player, "teller")) {
    player.sendMessage("§e[Central Bank] You already have an active menu open.");
    return;
  }

  const token = SessionManager.token(player);
  let community:CommunityLink|undefined;
  let openCollections = false;
  try {
    if(initial){
      if(!platform.bank.canUseTeller(player))return;
      const handler=initial==='earnings'?handleEarningsFlow:handleRecoveryFlow;
      if(!await handler(player,platform,platform.account(player)))return;
    }
    for (let iter = 0; iter < MAX_TELLER_ITERATIONS; iter++) {
      if (!player.isValid) return;

      const accountId = platform.account(player);
      if (iter === 0) showCapturedSaleNotice(player, platform);
      const balRes = platform.engine.getBalance(accountId);
      if (!balRes.ok) {
        await showMessage(player, "Account Unavailable", `Your balance could not be loaded: ${balRes.error.message}. Please try again later.`, "Close");
        return;
      }
      const coins = balRes.value.coins;
      const diamonds = coins / 10;

      const isMaintenance = platform.bank.isMaintenance();
      const canMutate = platform.bank.canUseTeller(player);

      const pending = balRes.value.pendingCoins;
      let statusHeader = `Balance: ${tone('value', `${coins.toLocaleString()} coins`)}` +
        (pending ? `\nPending earnings: ${tone('value', `${pending.toLocaleString()} coins`)}` : '') +
        `\n${tone('muted', '1 diamond = 10 coins')}`;
      if (!platform.engine.getBankCommission?.()?.commissioned) {
        statusHeader += '\n§eBank setup is incomplete. Operator: Bank Setup & Commission. Storage must be linked and protection verified before services open.';
      } else if (isMaintenance) {
        statusHeader += "\n§c⚠ Bank is currently undergoing scheduled maintenance. Financial transactions are paused.";
      } else if (!canMutate) {
        statusHeader += "\n§e⚠ Bank teller services are currently restricted (verify proximity and gateway readiness).";
      }

      type TellerChoice = 'openStall' | 'deposit' | 'withdraw' | 'transfer' | 'earnings' | 'card' | 'services' | 'recover' | 'template' | 'collect' | CommunityLink;
      const res = await showMenu<TellerChoice>(player, {
        area: 'Bank', screen: 'Teller', exit: 'close',
        body: [statusHeader],
        buttons: [
          { id: 'deposit', label: menuLabels.deposit, role: 'primary', detail: 'Diamonds → coins', icon: 'textures/items/diamond' },
          { id: 'withdraw', label: menuLabels.withdraw, detail: 'Coins → diamonds', icon: 'textures/items/diamond' },
          { id: 'transfer', label: menuLabels.transfer, detail: 'Send to another player', icon: 'textures/items/gold_nugget' },
          { id: 'earnings', label: menuLabels.earnings, detail: pending ? `${pending.toLocaleString()} coins waiting` : 'Nothing waiting', icon: 'textures/items/gold_ingot' },
          { id: 'card', label: menuLabels.activateCard, detail: 'Free · pair or replace a lost card', icon: 'textures/items/paper' },
          { id: 'services', label: menuLabels.services, detail: 'Stalls, Item Requests, upgrades', icon: 'textures/items/paper' },
          { id: 'recover', label: menuLabels.recovery, detail: 'Collect held or undelivered goods', icon: 'textures/blocks/chest_front' },
          { id: 'template', label: menuLabels.template, detail: '100 coins each', icon: 'textures/items/netherite_upgrade_smithing_template' },
          { id: 'collect', label: menuLabels.collect, detail: 'See everything waiting for you', icon: 'textures/blocks/chest_front' },
          ...(platform.stallSelection&&![...platform.engine.getLedger().stalls.values()].some(stall=>stall.ownerAccountId===accountId)?[{id:'openStall' as const,label:menuLabels.openStall,detail:'Choose your position in the bank',icon:'textures/blocks/chest_front'}]:[]),
          ...communityLinks,
        ],
      });
      if (res.kind !== 'selected' || res.id === 'exit' || !SessionManager.isCurrent(player,token)) return;
      community=communityLinks.find(link=>link.id===res.id)?.id;
      if(community)break;
      if(res.id==='collect'){openCollections=true;break;}

      let reopenTeller = false;
      switch (res.id) {
        case 'deposit': reopenTeller = await handleDepositFlow(player, platform, accountId); break;
        case 'withdraw': reopenTeller = await handleWithdrawFlow(player, platform, accountId); break;
        case 'transfer': await handleTransferFlow(player, platform, 'teller'); break;
        case 'earnings': reopenTeller = await handleEarningsFlow(player, platform, accountId); break;
        case 'card': reopenTeller = await handleCardIssueFlow(player, platform); break;
        case 'openStall': platform.stallSelection?.start(player);break;
        case 'services': await openPlayerServicesMenu(player, platform); break;
        case 'recover': reopenTeller = await handleRecoveryFlow(player, platform, accountId); break;
        case 'template': await openTemplateShop(player, platform); break;
      }

      if (!reopenTeller) {
        return;
      }
    }
  } finally {
    if(SessionManager.isCurrent(player,token))SessionManager.release(player);
  }
  if(community&&player.isValid)await openCommunityLink(player,community);
  if(openCollections&&player.isValid)await openReadyToCollect(player,platform);
}

async function handleEarningsFlow(player: Player, platform: EconomyPlatform, accountId: string): Promise<boolean> {
  if (!platform.bank.canUseTeller(player)) {
    player.sendMessage("§cVisit the active teller downstairs to collect earnings.");
    return false;
  }
  const token=SessionManager.token(player);
  const balance = platform.engine.getBalance(accountId);
  if (!balance.ok) { player.sendMessage(`§cBalance unavailable: ${balance.error.message}`); return false; }
  if (balance.value.pendingCoins === 0) {
    return (await showMessage(player, "No pending earnings", "You have collected all your earnings. New sales will appear here.", "Back to Teller")) === 0;
  }
  const response = await showConfirm(player, {
    area: "Collect earnings", screen: '',
    lines: [`Collect ${balance.value.pendingCoins.toLocaleString()} coins?\n\nAvailable after collection: ${balance.value.totalWealth.toLocaleString()} coins.\nYour total wealth and leaderboard rank stay the same.`],
    confirmLabel: "Collect coins"
  });
  if (response !== 'confirmed') return false;
  if (!player.isValid || !SessionManager.isCurrent(player,token) || platform.account(player)!==accountId || !platform.bank.canUseTeller(player)) {
    player.sendMessage("§cCollection cancelled: return to the active teller downstairs."); return false;
  }
  const result = platform.engine.collectEarnings(accountId, balance.value.revision);
  if (!result.ok) { player.sendMessage(`§cCollection failed: ${result.error.message}`); return false; }
  platform.bank.refreshDisplays();
  if (result.value.collectedCoins > 0) {
    playTransactionSuccessFeedback(player, platform, {
      opId: result.value.opId,
      accountId,
    }, { sound: "random.orb" });
  }
  return (await showMessage(player, "Earnings collected", `${result.value.collectedCoins.toLocaleString()} coins are now available.\nAvailable: ${result.value.availableCoins.toLocaleString()} coins.`, "Back to Teller")) === 0;
}

/**
 * Handles diamond deposit flow.
 */
function tellerInventoryAction<T>(player: Player, platform: EconomyPlatform, account: string, token: number | undefined, action: () => T) {
  return changeMenuInventory(player, () => {
    if (!player.isValid || !SessionManager.isCurrent(player, token) || platform.account(player) !== account || !platform.bank.canUseTeller(player))
      throw Error('Teller access changed. Reopen the teller.');
    return action();
  });
}

async function handleDepositFlow(
  player: Player,
  platform: EconomyPlatform,
  accountId: string
): Promise<boolean> {
  const token = SessionManager.token(player);
  if (!player.isValid) return false;

  if (!platform.bank.canUseTeller(player)) {
    const backRes = await showMessage(
      player,
      "§cTransaction Unavailable",
      "The Central Bank cannot process deposits right now (maintenance or gateway paused).",
      "Back to Teller"
    );
    return backRes === 0;
  }

  const diamondCount = platform.inventory.countDiamonds(accountId);
  if (diamondCount <= 0) {
    // TRUTHFUL FIX: No invalid zero sliders!
    const backRes = await showMessage(
      player,
      "§cNo Diamonds Available",
      "You do not have any ordinary diamonds in your inventory to deposit.\n\n§7Rate: 1 diamond = 10 coins.",
      "Back to Teller"
    );
    return backRes === 0;
  }

  // Input modal: quantity of diamonds
  const modal = new ModalFormData()
    .title("Deposit Diamonds")
    .slider(
      `Select diamonds to deposit (Available: ${diamondCount}):`,
      1,
      diamondCount,
      { defaultValue: 1 }
    )
    .submitButton("Review Deposit");

  const modalRes: ModalFormResponse = await modal.show(player);
  if (modalRes.canceled || !modalRes.formValues) return false;

  const rawQty = modalRes.formValues[0];
  const depositQuantity = typeof rawQty === "number" ? Math.floor(rawQty) : 1;
  if (depositQuantity < 1 || depositQuantity > diamondCount) {
    player.sendMessage("§cInvalid deposit quantity.");
    return false;
  }

  const coinsCredited = depositQuantity * 10;

  // Confirmation screen
  const confirmRes = await showConfirm(player, {
    area: "Confirm Diamond Deposit", screen: '',
    lines: [`§eDeposit Summary:\n\n` +
      `§7Diamonds to Deposit: §b${depositQuantity} diamonds\n` +
      `§7Coins to Credit: §6+${coinsCredited} coins\n` +
      `§7Exchange Rate: §f1 diamond = 10 coins\n\n` +
      `§fDo you confirm this exchange?`],
    confirmLabel: "Confirm Deposit"
  });
  if (confirmRes !== 'confirmed') {
    player.sendMessage("§7Deposit cancelled.");
    return false;
  }

  // REACQUIRE STATE AFTER EVERY AWAIT
  if (!player.isValid) return false;
  if (!platform.bank.canUseTeller(player)) {
    player.sendMessage("§cDeposit failed: bank availability changed.");
    return false;
  }

  const freshDiamonds = platform.inventory.countDiamonds(accountId);
  if (freshDiamonds < depositQuantity) {
    player.sendMessage("§cDeposit failed: diamond count in inventory changed.");
    return false;
  }

  // Execute deposit via Engine
  const result = await tellerInventoryAction(player, platform, accountId, token, () => platform.engine.deposit(accountId, depositQuantity));
  if (!result.ok) {
    player.sendMessage(`§cDeposit failed: ${result.error.message}`);
    return false;
  }

  platform.bank.refreshDisplays();
  playTransactionSuccessFeedback(player, platform, result.value, { sound: "random.orb" });

  const successRes = await showMessage(
    player,
    "§aDeposit Successful",
    `§7Credited: §6+${result.value.coinsCredited} coins\n` +
    `§7New Balance: §6${result.value.newBalanceCoins} coins\n` +
    `§7Operation ID: ${result.value.opId}`,
    "Back to Teller"
  );
  return successRes === 0;
}

/**
 * Handles diamond withdrawal flow.
 */
async function handleWithdrawFlow(
  player: Player,
  platform: EconomyPlatform,
  accountId: string
): Promise<boolean> {
  const token = SessionManager.token(player);
  if (!player.isValid) return false;

  if (!platform.bank.canUseTeller(player)) {
    const backRes = await showMessage(
      player,
      "§cTransaction Unavailable",
      "The Central Bank cannot process withdrawals right now (maintenance or gateway paused).",
      "Back to Teller"
    );
    return backRes === 0;
  }

  const balRes = platform.engine.getBalance(accountId);
  if (!balRes.ok) {
    await showMessage(player, "Account Unavailable", `Your balance could not be loaded: ${balRes.error.message}. Please try again later.`, "Close");
    return false;
  }
  const coins = balRes.value.coins;
  const useFeePolicy = platform.engine.getConfig?.()?.storageBackend === 'cow';
  const coinCostPerDiamond = useFeePolicy ? 11 : 10;
  const maxDiamondsByCoins = Math.floor(coins / coinCostPerDiamond);

  if (maxDiamondsByCoins <= 0) {
    // TRUTHFUL FIX: No invalid zero sliders!
    const backRes = await showMessage(
      player,
      "§cInsufficient Balance",
      `Your balance is §6${coins} coins§c.\nMinimum withdrawal is ${coinCostPerDiamond} coins (1 diamond${useFeePolicy ? ' plus the 1-coin fee' : ''}).`,
      "Back to Teller"
    );
    return backRes === 0;
  }

  const capacity = platform.inventory.getDiamondCapacity(accountId);
  if (capacity <= 0) {
    const backRes = await showMessage(
      player,
      "§cInventory Full",
      "Your inventory has no room to receive diamonds. Please make space before withdrawing.",
      "Back to Teller"
    );
    return backRes === 0;
  }

  const allowedDiamonds = Math.min(maxDiamondsByCoins, capacity);

  const modal = new ModalFormData()
    .title("Withdraw Diamonds")
    .slider(
      `Select diamonds to withdraw (Max: ${allowedDiamonds}):`,
      1,
      allowedDiamonds,
      { defaultValue: 1 }
    )
    .submitButton("Review Withdrawal");

  const modalRes: ModalFormResponse = await modal.show(player);
  if (modalRes.canceled || !modalRes.formValues) return false;

  const rawQty = modalRes.formValues[0];
  const withdrawDiamonds = typeof rawQty === "number" ? Math.floor(rawQty) : 1;
  if (withdrawDiamonds < 1 || withdrawDiamonds > allowedDiamonds) {
    player.sendMessage("§cInvalid withdrawal quantity.");
    return false;
  }

  const coinsToDebit = withdrawDiamonds * coinCostPerDiamond;

  const confirmRes = await showConfirm(player, {
    area: "Confirm Diamond Withdrawal", screen: '',
    lines: [`§eWithdrawal Summary:\n\n` +
      `§7Diamonds to Receive: §b${withdrawDiamonds} diamonds\n` +
      `§7Coins to Debit: §6-${coinsToDebit} coins\n` +
      (useFeePolicy ? `§7Included withdrawal fee: §6${withdrawDiamonds} coins\n` : '') +
      `§7Remaining Balance: §6${coins - coinsToDebit} coins\n\n` +
      `§fDo you confirm this withdrawal?`],
    confirmLabel: "Confirm Withdrawal"
  });
  if (confirmRes !== 'confirmed') {
    player.sendMessage("§7Withdrawal cancelled.");
    return false;
  }

  // REACQUIRE STATE AFTER EVERY AWAIT
  if (!player.isValid) return false;
  if (!platform.bank.canUseTeller(player)) {
    player.sendMessage("§cWithdrawal failed: bank availability changed.");
    return false;
  }

  const freshCapacity = platform.inventory.getDiamondCapacity(accountId);
  if (freshCapacity < withdrawDiamonds) {
    player.sendMessage("§cWithdrawal failed: inventory capacity changed.");
    return false;
  }

  // Execute withdrawal in Engine
  const result = await tellerInventoryAction(player, platform, accountId, token, () => useFeePolicy
    ? platform.engine.withdrawDiamonds(accountId, withdrawDiamonds) : platform.engine.withdraw(accountId, coinsToDebit));
  if (!result.ok) {
    player.sendMessage(`§cWithdrawal failed: ${result.error.message}`);
    return false;
  }

  platform.bank.refreshDisplays();
  playTransactionSuccessFeedback(player, platform, result.value, { sound: "random.orb" });

  const successRes = await showMessage(
    player,
    "§aWithdrawal Successful",
    `§7Dispensed: §b${result.value.diamondCountDispensed} diamonds\n` +
    `§7Coins Debited: §6-${result.value.coinsDebited}\n` +
    `§7New Balance: §6${result.value.newBalanceCoins} coins\n` +
    `§7Operation ID: ${result.value.opId}`,
    "Back to Teller"
  );
  return successRes === 0;
}

/**
 * Handles Server Card issuance with bounded cooldown and item space check.
 */
async function handleCardIssueFlow(
  player: Player,
  platform: EconomyPlatform
): Promise<boolean> {
  if (!player.isValid) return false;
  if (!platform.bank.canUseTeller(player)) {
    player.sendMessage(!platform.engine.getBankCommission?.()?.commissioned
      ? '§cThe bank is placed but setup is incomplete. Operator: /economy:admin → Bank Setup & Commission. Link the required storage and commission the bank; turning maintenance off alone does not activate services.'
      : platform.bank.isMaintenance()
      ? '§cServer Card activation is paused while bank maintenance is enabled. Operator: /economy:admin → Maintenance Mode. All five tellers reopen together when the bank is ready.'
      : '§cServer Card activation is unavailable. Stay within 8 blocks of a downstairs Bank Teller; bank commissioning, storage and protection must be ready.');
    return false;
  }

  const accountId = platform.account(player);
  const activationRequired = platform.engine.getConfig?.()?.storageBackend === 'cow';
  const token = SessionManager.token(player);
  if (activationRequired) {
    const activation = platform.engine.activateBankCard(accountId);
    if (!activation.ok) {
      player.sendMessage(`§c[Central Bank] Card activation could not be saved: ${activation.error.message}`);
      return false;
    }
    try { await tellerInventoryAction(player, platform, accountId, token, () => bindUnboundBankCards(player, accountId)); }
    catch {
      player.sendMessage('§e[Central Bank] Account activation is saved. Card pairing is pending; return to this teller when your inventory is accessible.');
      return false;
    }
    if (hasAccountBankCard(player, accountId)) {
      player.sendMessage('§a[Central Bank] Your Server Card is activated. No stall or storage column was assigned; enable a service at the teller when ready.');
      return false;
    }
  }

  const now = Date.now();
  const lastIssued = cardIssueCooldowns.get(player.id) ?? 0;
  if (now - lastIssued < CARD_COOLDOWN_MS) {
    const remainingSec = Math.ceil((CARD_COOLDOWN_MS - (now - lastIssued)) / 1000);
    const backRes = await showMessage(
      player,
      "§cCard Issuance Cooldown",
      `Please wait §e${remainingSec} seconds§7 before requesting another Server Card.`,
      "Back to Teller"
    );
    return backRes === 0;
  }

  // Check if player already carries a server card
  const alreadyHasCard = !activationRequired && platform.inventory.hasItem(
    platform.account(player),
    (item) => item.typeId === "economy:bank_card",
    1
  );

  if (alreadyHasCard) {
    const backRes = await showMessage(
      player,
      "§eServer Card In Inventory",
      "You already have a Server Card in your inventory.\nCards are reusable and read-only.",
      "Back to Teller"
    );
    return backRes === 0;
  }

  try {
    const cardStack = new ItemStack("economy:bank_card", 1);
    if (activationRequired) cardStack.setDynamicProperty(BANK_CARD_OWNER_PROPERTY, accountId);
    protectPortableItem(cardStack);
    const delivery = await tellerInventoryAction(player, platform, accountId, token, () => {
      const hasCard = activationRequired ? hasAccountBankCard(player, accountId)
        : platform.inventory.hasItem(accountId, item => item.typeId === 'economy:bank_card', 1);
      if (hasCard) return undefined;
      return platform.inventory.addItem(accountId, cardStack);
    });
    if (!delivery) {
      player.sendMessage('§a[Central Bank] Your Server Card is already in your inventory.');
      return false;
    }

    if (!delivery.success || delivery.overflowCount > 0) {
      const backRes = await showMessage(
        player,
        "§cInventory Full",
        activationRequired
          ? "Your account is activated, but your inventory has no empty slot for its Server Card. Free a slot; card delivery and pairing will retry automatically. No stall or storage column was assigned."
          : "Your inventory has no empty slots to receive the Server Card.",
        "Back to Teller"
      );
      return backRes === 0;
    }

    cardIssueCooldowns.set(player.id, now);
    player.sendMessage(
      "§a[Central Bank] Server Card issued! You can use it within the 2048x2048 Overworld zone to inspect your balance and stall listings."
    );
    return false;
  } catch {
    player.sendMessage("§cUnable to issue Server Card at this time.");
    return false;
  }
}

/**
 * Handles recovery claim flow for quarantined goods.
 */
async function handleRecoveryFlow(
  player: Player,
  platform: EconomyPlatform,
  accountId: string
): Promise<boolean> {
  if (!player.isValid) return false;
  const recoveryToken=SessionManager.token(player);

  const recoveries = platform.engine.getRecoveryEntries(accountId);
  const pending = recoveries.filter((r) => r.status === "PENDING");

  if (pending.length === 0) {
    const backRes = await showMessage(
      player,
      "§dItem Recovery Vault",
      "No pending recovery items found for your account.\nAll transactions are clean and reconciled.",
      "Back to Teller"
    );
    return backRes === 0;
  }

  const res=await showMenu(player,{area:'Pending Item Recoveries',body:[`${pending.length} items awaiting collection`],
    buttons:pending.map(r=>({id:'recovery:'+r.recoveryId,label:(r.cargo?.name||r.itemPreview.nameTag||r.itemPreview.typeId)+' x'+r.count,
      detail:r.reason,icon:'textures/blocks/chest_front'}))});
  if(res.kind!=='selected')return false;
  if(res.id==='exit')return true;
  const selectedEntry=pending.find(r=>'recovery:'+r.recoveryId===res.id);
  if (!selectedEntry) return false;

  const cargoDetails=selectedEntry.cargo?.components.map((component,index)=>{
    const remaining=selectedEntry.cargo!.pieces.filter(piece=>piece.component===index).reduce((sum,piece)=>sum+piece.count-piece.delivered,0);
    return remaining?`${remaining} × ${component.preview.nameTag||component.preview.typeId}${component.preview.damage!==undefined?` (damage ${component.preview.damage})`:''}`:'';
  }).filter(Boolean).join('\n');
  const confirmRes = await showConfirm(player, {
    area: "Claim Quarantined Item", screen: '',
    lines: [`§eItem Details:\n` +
      `§7Item: §f${selectedEntry.cargo?.name || selectedEntry.itemPreview.nameTag || selectedEntry.itemPreview.typeId} x${selectedEntry.count}\n` +
      (cargoDetails?`${cargoDetails}\n\nAll remaining components need inventory space. Confirmed deliveries will not be repeated.\n`:'') +
      `§7Reason: §7${selectedEntry.reason}\n` +
      `§7Recovery ID: §7${selectedEntry.recoveryId}\n\n` +
      `§fClaim this item into your inventory?`],
    confirmLabel: "Claim Item"
  });
  if (confirmRes !== 'confirmed') return false;
  if(!player.isValid||!SessionManager.isCurrent(player,recoveryToken)||platform.account(player)!==accountId)return false;

  // REACQUIRE AFTER AWAIT
  if (!player.isValid) return false;
  if (!platform.bank.canUseTeller(player)) {
    player.sendMessage("§cClaim failed: bank conditions changed.");
    return false;
  }

  if(selectedEntry.cargo){
    let total=0;
    for(let step=0;step<96;step++){
      if(!player.isValid||!SessionManager.isCurrent(player,recoveryToken)||platform.account(player)!==accountId||!platform.bank.canUseTeller(player)){
        if(player.isValid)player.sendMessage(`§eRecovery paused after ${total} items. The remaining originals stay in your recovery vault.`);return false;
      }
      const result=await tellerInventoryAction(player,platform,accountId,recoveryToken,()=>platform.engine.claimRecoveryItem(accountId,selectedEntry.recoveryId));
      if(!result.ok){player.sendMessage(`§eRecovery paused after ${total} items: ${result.error.message}`);return false;}
      total+=result.value.count;
      if(result.value.count===0&&result.value.moreRemaining){player.sendMessage(`§eRecovery paused after ${total} items. Make inventory room before collecting the remaining originals.`);return false;}
      if(!result.value.moreRemaining){
        if(!result.value.blockedRemainder)playTransactionSuccessFeedback(player,platform,result.value,{sound:'note.harp'});
        player.sendMessage(result.value.blockedRemainder?`§eRetrieved ${total} confirmed items. The remaining component needs operator review.`:`§a[Recovery] Retrieved all ${total} remaining pack items.`);return false;
      }
    }
    if(player.isValid)player.sendMessage('§eRecovery paused safely. Reopen Item Recovery for any remaining items.');return false;
  }

  const claimRes = await tellerInventoryAction(player,platform,accountId,recoveryToken,()=>platform.engine.claimRecoveryItem(accountId,selectedEntry.recoveryId));
  if (!claimRes.ok) {
    player.sendMessage(`§cClaim failed: ${claimRes.error.message}`);
    return false;
  }

  // Confirmed commit and full delivery only (no partial delivery feedback)
  if (claimRes.value.count === selectedEntry.count) {
    playTransactionSuccessFeedback(player, platform, claimRes.value, { sound: "note.harp" });
  }

  player.sendMessage(`§a[Recovery] Successfully retrieved §f${selectedEntry.itemPreview.typeId} x${claimRes.value.count}§a!`);
  return false;
}

/**
 * Utility helper to display a simple MessageFormData notice.
 */
async function showMessage(
  player: Player,
  title: string,
  body: string,
  buttonText: string
): Promise<number | undefined> {
  const form=buildConfirm({area:title,screen:'',lines:[body],confirmLabel:buttonText,cancelLabel:'Close'});
  const res: MessageFormResponse = await form.show(player);
  return res.selection;
}
