import {menuLabels} from './ui/menu_labels.js';
import {communityLinks,openCommunityLink,type CommunityLink} from './community_links.js';
import {openReadyToCollect} from './ready_to_collect.js';
import {changeMenuInventory} from '../runtime/menu_inventory.js';
import {openTemplateShop} from './template_shop_ui.js';
import {friendlyItemName,itemIcon} from './item_presentation.js';
import { bankRulesSpec } from './stock_bank_rules.js';
import {WITHDRAWAL_BASE_COINS_PER_DIAMOND,WITHDRAWAL_FEE_COINS_PER_DIAMOND} from '../core/fee_policy.js';
/**
 * Central Bank & Player Economy — Teller Menus & Interactions
 * Implements deposit, withdrawal, server card issuing,
 * and recovery claims with strict session lifecycle and proximity checks.
 */

import {
  ModalFormData,
  type ModalFormResponse,
} from "@minecraft/server-ui";
import { world, type Player } from "@minecraft/server";
import type { EconomyPlatform, QuarantineRecord } from "./types.js";
import {
  SessionManager,
} from "./validation.js";
import { deliverProtectedServerCard } from "./portable_items.js";
import { WORDS, buildConfirm, modalTitle, paginate, plain, showConfirm, showMenu, tone } from "./ui/menu.js";
import { playTransactionSuccessFeedback } from "./transaction_feedback.js";
import { hasAccountBankCard } from './bank_access.js';
import { handleTransferFlow } from './transfers_ui.js';
import { openPlayerServicesMenu } from './player_services_ui.js';
import { showCapturedSaleNotice } from './sale_notices.js';

// Per-player server card issue cooldown tracking (60s)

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
      if (!player.isValid || !SessionManager.isCurrent(player, token)) return;

      const accountId = platform.account(player);
      if (iter === 0) showCapturedSaleNotice(player, platform);
      const balRes = platform.engine.getBalance(accountId);
      if (!balRes.ok) {
        await showMessage(player, "Account Unavailable", `Your balance could not be loaded: ${balRes.error.message}. Please try again later.`, "Close");
        return;
      }
      const coins = balRes.value.coins;
      const rate = platform.engine.getConfig?.()?.diamondToCoinRate ?? 10;

      const isMaintenance = platform.bank.isMaintenance();
      const canMutate = platform.bank.canUseTeller(player);

      const pending = balRes.value.pendingCoins;
      let notice = '';
      let statusHeader = `Balance: ${tone('value', `${coins.toLocaleString()} coins`)}` +
        (pending ? `\nPending earnings: ${tone('value', `${pending.toLocaleString()} coins`)}` : '') +
        `\n${tone('muted', `1 diamond = ${rate} coins`)}`;
      if (!platform.engine.getBankCommission?.()?.commissioned) {
        notice = '§eBank setup is incomplete. Operator: Bank Setup & Commission. Storage must be linked and protection verified before services open.'; statusHeader += '\n' + notice;
      } else if (isMaintenance) {
        notice = "§c⚠ Bank is currently undergoing scheduled maintenance. Financial transactions are paused."; statusHeader += '\n' + notice;
      } else if (!canMutate) {
        notice = "§e⚠ Bank teller services are currently restricted (verify proximity and gateway readiness)."; statusHeader += '\n' + notice;
      }

      type TellerChoice = 'openStall' | 'deposit' | 'withdraw' | 'transfer' | 'earnings' | 'card' | 'services' | 'recover' | 'template' | 'collect' | 'rules' | CommunityLink;
      const res = await showMenu<TellerChoice>(player, {
        area: 'Bank', screen: 'Teller', exit: 'close',
        body: [statusHeader],
        summary: { caption: 'Available balance', headline: `${coins.toLocaleString()} coins`,
          note: notice || (pending ? `${pending.toLocaleString()} coins waiting in sale earnings.` : `1 diamond = ${rate} coins`) },
        buttons: [
          { id: 'deposit', label: menuLabels.deposit, role: 'primary', detail: 'Diamonds → coins', icon: 'textures/items/diamond' },
          { id: 'withdraw', label: menuLabels.withdraw, detail: 'Coins → diamonds', icon: 'textures/items/diamond' },
          { id: 'transfer', label: menuLabels.transfer, detail: 'Send to another player', icon: 'textures/items/gold_nugget' },
          { id: 'earnings', label: menuLabels.earnings, detail: pending ? `${pending.toLocaleString()} coins waiting` : 'Nothing waiting', icon: 'textures/items/gold_ingot' },
          { id: 'card', label: menuLabels.activateCard, detail: 'Free · pair your Server Card', icon: 'textures/items/paper' },
          { id: 'services', label: menuLabels.services, detail: 'Stalls, Item Requests, upgrades', icon: 'textures/items/paper' },
          { id: 'recover', label: menuLabels.recovery, detail: 'Collect held or undelivered goods', icon: 'textures/blocks/chest_front' },
          { id: 'template', label: menuLabels.template, detail: '100 coins each', icon: 'textures/items/netherite_upgrade_smithing_template' },
          { id: 'collect', label: menuLabels.collect, detail: 'See everything waiting for you', icon: 'textures/blocks/chest_front' },
          ...(platform.stallSelection&&![...platform.engine.getLedger().stalls.values()].some(stall=>stall.ownerAccountId===accountId)?[{id:'openStall' as const,label:menuLabels.openStall,detail:'Choose your position in the bank',icon:'textures/blocks/chest_front'}]:[]),
          ...communityLinks,
          { id: 'rules', label: 'Rules & fees', detail: 'Rates, fees, cards & limits', icon: 'textures/items/book_normal' },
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
        case 'transfer': reopenTeller = await handleTransferFlow(player, platform, 'teller'); break;
        case 'earnings': reopenTeller = await handleEarningsFlow(player, platform, accountId); break;
        case 'card': reopenTeller = await handleCardIssueFlow(player, platform); break;
        case 'openStall': platform.stallSelection?.start(player);break;
        case 'services': reopenTeller = await openPlayerServicesMenu(player, platform); break;
        case 'recover': reopenTeller = await handleRecoveryFlow(player, platform, accountId); break;
        case 'template': await openTemplateShop(player, platform); break;
        case 'rules': reopenTeller = await showBankRulesFlow(player, platform, accountId); break;
      }

      if (!reopenTeller) {
        return;
      }
    }
  } finally {
    if(SessionManager.isCurrent(player,token))SessionManager.release(player);
  }
  if(community&&player.isValid)await openCommunityLink(player,community);
  if(openCollections&&player.isValid)await openReadyToCollect(player,platform,{origin:'teller'});
}

async function showBankRulesFlow(
  player: Player,
  platform: EconomyPlatform,
  accountId: string
): Promise<boolean> {
  const token = SessionManager.token(player);
  if (!player.isValid || !SessionManager.isCurrent(player, token) || platform.account(player) !== accountId) {
    return false;
  }
  const res = await showMenu(
    player,
    bankRulesSpec({
      config: platform.engine.getConfig?.(),
    })
  );
  return (
    res.kind === 'selected' &&
    res.id === 'exit' &&
    player.isValid &&
    SessionManager.isCurrent(player, token) &&
    platform.account(player) === accountId
  );
}

async function handleEarningsFlow(player: Player, platform: EconomyPlatform, accountId: string): Promise<boolean> {
  if (!platform.bank.canUseTeller(player)) {
    player.sendMessage("§cVisit the active teller downstairs to collect earnings.");
    return false;
  }
  const token = SessionManager.token(player);
  const balance = platform.engine.getBalance(accountId);
  if (!balance.ok) { player.sendMessage(`§cBalance unavailable: ${balance.error.message}`); return false; }
  if (balance.value.pendingCoins <= 0) {
    return (await showMessage(player, "No pending earnings", "You have collected all your earnings. New sales will appear here.", "Back to Teller")) === 0;
  }
  const pendingCoins = balance.value.pendingCoins;
  const availableAfter = balance.value.coins + pendingCoins;
  const response = await showConfirm(player, {
    area: "Collect earnings", screen: '',
    lines: [
      `Pending earnings: ${tone('value', `${pendingCoins.toLocaleString()} ${pendingCoins === 1 ? 'coin' : 'coins'}`)}`,
      `Available balance after collection: ${tone('value', `${availableAfter.toLocaleString()} ${availableAfter === 1 ? 'coin' : 'coins'}`)}`,
      "Your total wealth and leaderboard rank stay the same.",
    ],
    confirmLabel: "Collect coins",
    cancelLabel: WORDS.cancel,
  });
  if (response !== 'confirmed') return false;
  if (!player.isValid || !SessionManager.isCurrent(player, token) || platform.account(player) !== accountId || !platform.bank.canUseTeller(player)) {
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
      "Transaction Unavailable",
      "The Central Bank cannot process deposits right now (maintenance or gateway paused).",
      "Back to Teller"
    );
    return backRes === 0;
  }

  const config = platform.engine.getConfig?.();
  const rate = config?.diamondToCoinRate ?? 10;
  const diamondCount = platform.inventory.countDiamonds(accountId);
  if (diamondCount <= 0) {
    // TRUTHFUL FIX: No invalid zero sliders!
    const backRes = await showMessage(
      player,
      "No Diamonds Available",
      `You do not have any ordinary diamonds in your inventory to deposit.\n\n${tone('muted', `Exchange rate: 1 diamond = ${rate} coins`)}`,
      "Back to Teller"
    );
    return backRes === 0;
  }

  const balRes = platform.engine.getBalance(accountId);
  const maxByCap = balRes.ok && config?.maxBalanceCoins !== undefined
    ? Math.max(0, Math.floor((config.maxBalanceCoins - balRes.value.totalWealth) / rate))
    : diamondCount;
  const usableDiamonds = Math.min(diamondCount, maxByCap);
  if (usableDiamonds <= 0) {
    const backRes = await showMessage(
      player,
      "Balance Limit Reached",
      "Your account is at the maximum coin balance limit, so no additional diamonds can be deposited right now.",
      "Back to Teller"
    );
    return backRes === 0;
  }

  // Input modal: quantity of diamonds
  const modal = new ModalFormData()
    .title(modalTitle("Deposit Diamonds"))
    .slider(
      `Diamonds to deposit (Usable: ${usableDiamonds} · 1 diamond = ${rate} coins)`,
      1,
      usableDiamonds,
      { defaultValue: 1 }
    )
    .submitButton("Review Deposit");

  const modalRes: ModalFormResponse = await modal.show(player);
  if (modalRes.canceled || !modalRes.formValues) return false;
  if (!player.isValid || !SessionManager.isCurrent(player, token) || platform.account(player) !== accountId) return false;

  const rawQty = modalRes.formValues[0];
  const depositQuantity = typeof rawQty === "number" ? Math.floor(rawQty) : 0;
  if (!Number.isSafeInteger(depositQuantity) || depositQuantity < 1 || depositQuantity > usableDiamonds) {
    player.sendMessage("§cInvalid deposit quantity.");
    return false;
  }

  const coinsCredited = depositQuantity * rate;
  const currentCoins = balRes.ok ? balRes.value.coins : undefined;

  // Confirmation screen
  const confirmRes = await showConfirm(player, {
    area: "Bank", screen: "Confirm deposit",
    lines: [
      `Diamonds to deposit: ${tone('value', `${depositQuantity} ${depositQuantity === 1 ? 'diamond' : 'diamonds'}`)}`,
      `Exchange rate: 1 diamond = ${rate} coins`,
      `Coins to credit: ${tone('success', `+${coinsCredited.toLocaleString()} ${coinsCredited === 1 ? 'coin' : 'coins'}`)}`,
      ...(currentCoins !== undefined ? [`Available balance after deposit: ${tone('value', `${(currentCoins + coinsCredited).toLocaleString()} coins`)}`] : []),
      "Confirm this deposit?",
    ],
    confirmLabel: "Confirm Deposit",
    cancelLabel: WORDS.cancel,
  });
  if (confirmRes !== 'confirmed') {
    player.sendMessage("§7Deposit cancelled.");
    return false;
  }

  // REACQUIRE STATE AFTER EVERY AWAIT
  if (!player.isValid || !SessionManager.isCurrent(player, token) || platform.account(player) !== accountId) return false;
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
  if (result.value.diamondCount >= 10) {
    world.sendMessage(`${tone('success','[Central Bank]')} ${plain(player.name)} deposited ${tone('value',`${result.value.diamondCount} diamonds`)}.`);
  }

  const successRes = await showMessage(
    player,
    "Deposit Successful",
    `Credited: +${result.value.coinsCredited.toLocaleString()} coins\n` +
    `New Balance: ${result.value.newBalanceCoins.toLocaleString()} coins\n` +
    `Operation ID: ${result.value.opId}`,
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
      "Transaction Unavailable",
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
  const config = platform.engine.getConfig?.();
  const useFeePolicy = config?.storageBackend === 'cow';
  const baseRate = useFeePolicy ? WITHDRAWAL_BASE_COINS_PER_DIAMOND : (config?.diamondToCoinRate ?? 10);
  const feePerDiamond = useFeePolicy ? WITHDRAWAL_FEE_COINS_PER_DIAMOND : 0;
  const coinCostPerDiamond = baseRate + feePerDiamond;
  const maxDiamondsByCoins = Math.floor(coins / coinCostPerDiamond);

  if (maxDiamondsByCoins <= 0) {
    // TRUTHFUL FIX: No invalid zero sliders!
    const backRes = await showMessage(
      player,
      "Insufficient Balance",
      `Your available balance is ${coins.toLocaleString()} ${coins === 1 ? 'coin' : 'coins'}.\nMinimum withdrawal is ${coinCostPerDiamond} coins (1 diamond${feePerDiamond ? ` plus the ${feePerDiamond}-coin fee` : ''}).`,
      "Back to Teller"
    );
    return backRes === 0;
  }

  const capacity = platform.inventory.getDiamondCapacity(accountId);
  if (capacity <= 0) {
    const backRes = await showMessage(
      player,
      "Inventory Full",
      "Your inventory has no room to receive diamonds. Please make space before withdrawing.",
      "Back to Teller"
    );
    return backRes === 0;
  }

  const allowedDiamonds = Math.min(maxDiamondsByCoins, capacity);

  const modal = new ModalFormData()
    .title(modalTitle("Withdraw Diamonds"))
    .slider(
      `Diamonds to withdraw (Usable max: ${allowedDiamonds} · All-in cost: ${coinCostPerDiamond} coins per diamond${feePerDiamond ? `, includes ${feePerDiamond}-coin fee` : ''})`,
      1,
      allowedDiamonds,
      { defaultValue: 1 }
    )
    .submitButton("Review Withdrawal");

  const modalRes: ModalFormResponse = await modal.show(player);
  if (modalRes.canceled || !modalRes.formValues) return false;
  if (!player.isValid || !SessionManager.isCurrent(player, token) || platform.account(player) !== accountId) return false;

  const rawQty = modalRes.formValues[0];
  const withdrawDiamonds = typeof rawQty === "number" ? Math.floor(rawQty) : 0;
  if (!Number.isSafeInteger(withdrawDiamonds) || withdrawDiamonds < 1 || withdrawDiamonds > allowedDiamonds) {
    player.sendMessage("§cInvalid withdrawal quantity.");
    return false;
  }

  const coinsToDebit = withdrawDiamonds * coinCostPerDiamond;
  const includedFee = withdrawDiamonds * feePerDiamond;
  const balanceAfter = coins - coinsToDebit;

  const confirmRes = await showConfirm(player, {
    area: "Bank", screen: "Confirm withdrawal",
    lines: [
      `Diamonds to receive: ${tone('value', `${withdrawDiamonds} ${withdrawDiamonds === 1 ? 'diamond' : 'diamonds'}`)}`,
      `Total debit: ${tone('warning', `-${coinsToDebit.toLocaleString()} ${coinsToDebit === 1 ? 'coin' : 'coins'}`)}`,
      `Included withdrawal fee: ${tone('muted', `${includedFee.toLocaleString()} ${includedFee === 1 ? 'coin' : 'coins'}`)}`,
      `Available balance after withdrawal: ${tone('value', `${balanceAfter.toLocaleString()} ${balanceAfter === 1 ? 'coin' : 'coins'}`)}`,
      `Keep enough open inventory space for ${withdrawDiamonds} ${withdrawDiamonds === 1 ? 'diamond' : 'diamonds'} before confirming.`,
    ],
    confirmLabel: "Confirm Withdrawal",
    cancelLabel: WORDS.cancel,
  });
  if (confirmRes !== 'confirmed') {
    player.sendMessage("§7Withdrawal cancelled.");
    return false;
  }

  // REACQUIRE STATE AFTER EVERY AWAIT
  if (!player.isValid || !SessionManager.isCurrent(player, token) || platform.account(player) !== accountId) return false;
  if (!platform.bank.canUseTeller(player)) {
    player.sendMessage("§cWithdrawal failed: bank availability changed.");
    return false;
  }

  const freshBalance = platform.engine.getBalance(accountId);
  if (!freshBalance.ok || freshBalance.value.coins < coinsToDebit) {
    player.sendMessage("§cWithdrawal failed: available balance changed.");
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
    "Withdrawal Successful",
    `Dispensed: ${result.value.diamondCountDispensed.toLocaleString()} ${result.value.diamondCountDispensed === 1 ? 'diamond' : 'diamonds'}\n` +
    `Coins Debited: -${result.value.coinsDebited.toLocaleString()} coins\n` +
    `New Balance: ${result.value.newBalanceCoins.toLocaleString()} coins\n` +
    `Operation ID: ${result.value.opId}`,
    "Back to Teller"
  );
  return successRes === 0;
}

/**
 * Handles activation and requests the shared issue-once Server Card delivery.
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
  }

  try {
    const delivery = await tellerInventoryAction(player, platform, accountId, token, () =>
      deliverProtectedServerCard(player, activationRequired ? accountId : undefined));
    if (!player.isValid || !SessionManager.isCurrent(player, token) || platform.account(player) !== accountId) return false;
    if (delivery === "ISSUED") {
      player.sendMessage("§a[Central Bank] Server Card issued. Keep it with you to use bank services.");
      return false;
    }
    if (delivery === "PRESENT") {
      const paired = !activationRequired || hasAccountBankCard(player, accountId);
      const back = await showMessage(player, paired ? "Server Card In Inventory" : "Server Card Already Present", paired
        ? "Keep your reusable Server Card paired to your account in inventory or offhand. Activation is free. No stall or storage column is assigned. Ask an operator for a replacement if it is lost."
        : "Return any held card to your inventory or offhand. Ask an operator if your card does not pair.",
        "Back to Teller");
      return back === 0;
    }
    if (delivery === "FULL") {
      const back = await showMessage(player, "Inventory Full",
        "Free a slot and initial Server Card delivery will retry. No stall or storage column was assigned.", "Back to Teller");
      return back === 0;
    }
    if (delivery === "REFUSED") {
      player.sendMessage("§e[Central Bank] This card was already issued. Ask an operator if you need a replacement.");
      return false;
    }
    player.sendMessage("§e[Central Bank] Card delivery is pending. Try again when your inventory is accessible.");
    return false;
  } catch {
    player.sendMessage("§cUnable to verify Server Card delivery at this time.");
    return false;
  }
}

function recoveryItemName(entry: QuarantineRecord): string {
  if (entry.cargo?.name) return plain(entry.cargo.name);
  if (entry.itemPreview.nameTag) return plain(entry.itemPreview.nameTag);
  return friendlyItemName(entry.itemPreview.typeId);
}

export function formatRecoveryReason(rawReason: string | undefined): string {
  const trimmed = rawReason?.trim() ?? '';
  const code = trimmed.split(/[\s:\[]/, 1)[0]?.toUpperCase() ?? '';
  if (code === 'BUY_PARTIAL_DELIVERY_REMAINDER') {
    return 'Part of a purchase didn’t fit in your inventory';
  }
  if (code === 'DELIST_PARTIAL_DELIVERY_REMAINDER') {
    return 'Part of a removed listing didn’t fit';
  }
  if (code === 'STALL_ABANDONED' || code === 'STALL_FORECLOSED') {
    return 'Your stall closed, so its stock was returned';
  }
  if (code === 'PACK_LISTING_INCOMPLETE_REAL_STOCK') {
    return 'A pack listing was missing stock, so its items were returned';
  }
  if (code.endsWith('_AMBIGUITY')) {
    return 'A delivery couldn’t be confirmed, so it’s held safely for you';
  }
  return 'Held safely for your account';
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
  const recoveryToken = SessionManager.token(player);
  let page = 0;

  for (let iter = 0; iter < MAX_TELLER_ITERATIONS; iter++) {
    if (!player.isValid || !SessionManager.isCurrent(player, recoveryToken) || platform.account(player) !== accountId) {
      return false;
    }

    const recoveries = platform.engine.getRecoveryEntries(accountId);
    const pending = recoveries.filter((r) => r.status === "PENDING");
    const blockedCount = recoveries.filter((r) => r.status === "BLOCKED").length;

    if (pending.length === 0) {
      const body = blockedCount > 0
        ? `No ready recovery items found right now.\n\n${blockedCount} held ${blockedCount === 1 ? 'delivery is' : 'deliveries are'} awaiting operator review.`
        : "No pending recovery items found for your account.\nAll transactions are clean and reconciled.";
      const backRes = await showMessage(
        player,
        "Item Recovery Vault",
        body,
        "Back to Teller"
      );
      return backRes === 0;
    }

    const list = paginate(pending, page);
    page = list.page;
    const summaryParts = [
      `${pending.length} ${pending.length === 1 ? 'item' : 'items'} awaiting collection`,
      ...(blockedCount > 0 ? [`${blockedCount} held for operator review`] : []),
    ];
    const res = await showMenu(player, {
      area: 'Pending Item Recoveries',
      body: [summaryParts.join(' · ')],
      pager: { page: list.page, pages: list.pages },
      buttons: list.items.map((r) => ({
        id: 'recovery:' + r.recoveryId,
        label: `${r.count} × ${recoveryItemName(r)}`,
        detail: formatRecoveryReason(r.reason),
        icon: itemIcon(r.itemPreview.typeId),
      })),
      exit: 'back',
    });
    if (res.kind !== 'selected') return false;
    if (res.id === 'exit') return true;
    if (res.id === 'previous') { page = Math.max(0, list.page - 1); continue; }
    if (res.id === 'next') { page = list.page + 1; continue; }
    if (!player.isValid || !SessionManager.isCurrent(player, recoveryToken) || platform.account(player) !== accountId) {
      return false;
    }

    const selectedEntry = list.items.find((r) => 'recovery:' + r.recoveryId === res.id);
    if (!selectedEntry) return false;
    const expectedSnapshot = JSON.stringify(selectedEntry);

    const itemLabel = recoveryItemName(selectedEntry);
    const reasonText = formatRecoveryReason(selectedEntry.reason);
    const typeName = friendlyItemName(selectedEntry.itemPreview.typeId);
    const cargoDetails = selectedEntry.cargo?.components.map((component, index) => {
      const remaining = selectedEntry.cargo!.pieces
        .filter((piece) => piece.component === index)
        .reduce((sum, piece) => sum + piece.count - piece.delivered, 0);
      if (!remaining) return '';
      const compName = component.preview.nameTag ? plain(component.preview.nameTag) : friendlyItemName(component.preview.typeId);
      return `${remaining} × ${compName}${component.preview.damage !== undefined ? ` (damage ${component.preview.damage})` : ''}`;
    }).filter(Boolean).join('\n');

    const confirmRes = await showConfirm(player, {
      area: "Bank",
      screen: "Claim recovery item",
      lines: [
        `Item: ${tone('value', itemLabel)}`,
        ...(selectedEntry.itemPreview.nameTag && !selectedEntry.cargo ? [`Item type: ${typeName}`] : []),
        `Quantity: ${tone('value', `${selectedEntry.count} ${selectedEntry.count === 1 ? 'item' : 'items'}`)}`,
        `Reason: ${reasonText}`,
        ...(cargoDetails
          ? [cargoDetails, "All remaining components need inventory space. Confirmed deliveries will not be repeated."]
          : ["Make sure you have enough inventory space before claiming into your inventory."]),
      ],
      confirmLabel: "Claim into inventory",
      cancelLabel: WORDS.cancel,
    });
    if (confirmRes === 'busy') return false;
    if (confirmRes !== 'confirmed') continue;

    // REACQUIRE AFTER AWAIT
    if (!player.isValid || !SessionManager.isCurrent(player, recoveryToken) || platform.account(player) !== accountId) return false;
    if (!platform.bank.canUseTeller(player)) {
      player.sendMessage("§cClaim failed: bank conditions changed.");
      return false;
    }

    const freshEntry = platform.engine.getRecoveryEntries(accountId).find(
      (r) => r.recoveryId === selectedEntry.recoveryId && r.status === "PENDING"
    );
    if (!freshEntry || JSON.stringify(freshEntry) !== expectedSnapshot) {
      player.sendMessage("§eRecovery item changed before confirmation. Please review your pending recoveries.");
      continue;
    }

    if (freshEntry.cargo) {
      let total = 0;
      for (let step = 0; step < 96; step++) {
        if (!player.isValid || !SessionManager.isCurrent(player, recoveryToken) || platform.account(player) !== accountId || !platform.bank.canUseTeller(player)) {
          if (player.isValid) player.sendMessage(`§eRecovery paused after ${total} items. The remaining originals stay in your recovery vault.`);
          return false;
        }
        const result = await tellerInventoryAction(player, platform, accountId, recoveryToken, () => platform.engine.claimRecoveryItem(accountId, freshEntry.recoveryId));
        if (!result.ok) { player.sendMessage(`§eRecovery paused after ${total} items: ${result.error.message}`); return false; }
        total += result.value.count;
        if (result.value.count === 0 && result.value.moreRemaining) { player.sendMessage(`§eRecovery paused after ${total} items. Make inventory room before collecting the remaining originals.`); return false; }
        if (!result.value.moreRemaining) {
          if (!result.value.blockedRemainder) playTransactionSuccessFeedback(player, platform, result.value, { sound: 'note.harp' });
          player.sendMessage(result.value.blockedRemainder ? `§eRetrieved ${total} confirmed items. The remaining component needs operator review.` : `§a[Recovery] Retrieved all ${total} remaining pack items.`);
          return false;
        }
      }
      if (player.isValid) player.sendMessage('§eRecovery paused safely. Reopen Item Recovery for any remaining items.');
      return false;
    }

    const claimRes = await tellerInventoryAction(player, platform, accountId, recoveryToken, () => platform.engine.claimRecoveryItem(accountId, freshEntry.recoveryId));
    if (!claimRes.ok) {
      player.sendMessage(`§cClaim failed: ${claimRes.error.message}`);
      return false;
    }

    // Confirmed commit and full delivery only (no partial delivery feedback)
    if (claimRes.value.count === freshEntry.count) {
      playTransactionSuccessFeedback(player, platform, claimRes.value, { sound: "note.harp" });
      player.sendMessage(`§a[Recovery] Successfully retrieved §f${claimRes.value.count} × ${itemLabel}§a!`);
    } else if (claimRes.value.count > 0) {
      player.sendMessage(`§e[Recovery] Retrieved ${claimRes.value.count} × ${itemLabel}. The remaining items stay in your recovery vault.`);
    } else {
      player.sendMessage('§e[Recovery] No items could fit in your inventory. Make room and try again.');
    }
    return false;
  }
  return false;
}

/**
 * Utility helper to display an informational notice (never a transaction confirmation).
 * Close-only notices use a single-button stock ActionFormData; notices with an affirmative or
 * Back action keep two choices (`button1` action and `Close`) via `buildConfirm`.
 */
async function showMessage(
  player: Player,
  title: string,
  body: string,
  buttonText: string
): Promise<number | undefined> {
  const action = plain(buttonText) || WORDS.close;
  if (action.toLocaleLowerCase() === WORDS.close.toLocaleLowerCase()) {
    await showMenu(player, {
      area: title,
      body: [body],
      buttons: [],
      exit: 'close',
    });
    return undefined;
  }
  const res = await buildConfirm({
    area: title,
    screen: '',
    lines: [body],
    confirmLabel: action,
    cancelLabel: WORDS.close,
  }).show(player);
  return res.canceled ? undefined : res.selection;
}
