import { TITLE_MAX, buildConfirm, modalTitle, paginate, plain, showMenu, tone, truncate } from './ui/menu.js';
import { FormCancelationReason, ModalFormData } from '@minecraft/server-ui';
import type { Player } from '@minecraft/server';
import type { EconomyPlatform } from './types.js';
import { requireBankAccess } from './bank_access.js';
import { SessionManager, validateIntegerText } from './validation.js';
import { playTransactionSuccessFeedback } from './transaction_feedback.js';

/** Caller owns the menu session; no financial state is held across form awaits. */
export async function handleTransferFlow(player: Player, platform: EconomyPlatform, source: 'teller' | 'card'): Promise<boolean> {
  const token = SessionManager.token(player);
  const sessionValid = () => token === undefined || SessionManager.isCurrent(player, token);
  const allowed = () =>
    player.isValid &&
    sessionValid() &&
    (source === 'teller' ? platform.bank.canUseTeller(player) : platform.bank.cardAllowed(player)) &&
    requireBankAccess(player, platform);
  if (!allowed()) return false;
  const senderId = platform.account(player);
  const all = Array.from(platform.engine.getLedger().accounts.values());
  const nameCounts = new Map<string, number>();
  for (const account of all) {
    const key = plain(account.displayName).toLocaleLowerCase();
    if (key) nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
  }
  // Never guess between two registered identities with the same display name.
  const recipients = all
    .map(account => ({
      accountId: account.accountId,
      rawDisplayName: account.displayName,
      label: plain(account.displayName),
    }))
    .filter(account => account.accountId !== senderId && account.label.length > 0 && nameCounts.get(account.label.toLocaleLowerCase()) === 1)
    .sort((a, b) => a.label.localeCompare(b.label) || a.accountId.localeCompare(b.accountId));
  if (recipients.length === 0) {
    player.sendMessage('§e[Central Bank] No unambiguous registered recipient is available. Ask an operator to resolve duplicate account names if needed.');
    return false;
  }
  let page = 0;
  for (let step = 0; step < 50; step++) {
    if (!allowed() || platform.account(player) !== senderId) return false;
    const list = paginate(recipients, page);
    page = list.page;
    const choice = await showMenu(player, {
      area: 'Bank',
      screen: 'Transfer coins',
      body: ['Choose a recipient. Offline players can receive coins.'],
      summary: {
        caption: 'Send coins to',
        headline: `${recipients.length} ${recipients.length === 1 ? 'player' : 'players'}`,
        note: 'Offline players can receive coins.',
      },
      buttons: list.items.map(row => ({
        id: 'account:' + row.accountId,
        label: row.label,
        icon: 'textures/items/name_tag',
      })),
      pager: list,
      exit: 'back',
    });
    if (choice.kind !== 'selected') return false;
    if (!allowed() || platform.account(player) !== senderId) return false;
    if (choice.id === 'exit') return true;
    if (choice.id === 'previous') { page--; continue; }
    if (choice.id === 'next') { page++; continue; }
    const chosen = list.items.find(row => 'account:' + row.accountId === choice.id);
    if (!chosen) return false;
    if (platform.account(player) !== senderId) {
      player.sendMessage('§eAccount identity changed; reopen the transfer menu.');
      return false;
    }
    const sender = platform.engine.getAccount(senderId);
    const recipient = platform.engine.getAccount(chosen.accountId);
    if (!sender || !recipient || recipient.displayName !== chosen.rawDisplayName) {
      player.sendMessage('§eRecipient identity changed; reopen the transfer menu.');
      return false;
    }
    const senderRevision = sender.revision;
    const recipientRevision = recipient.revision;
    const requestId = String((sender.lastTransferSequence ?? 0) + 1);
    const amountTitle = truncate(`Send to ${chosen.label}`, TITLE_MAX);
    const amountForm = await new ModalFormData()
      .title(modalTitle(amountTitle, 'Transfer coins', amountTitle))
      .textField(
        `Amount in whole coins (Available: ${sender.coins.toLocaleString()} coins)`,
        'Whole coins, e.g. 25'
      )
      .show(player);
    if (amountForm.canceled) {
      if (amountForm.cancelationReason === FormCancelationReason.UserBusy) {
        return false;
      }
      if (!allowed()) return false;
      if (platform.account(player) !== senderId) {
        player.sendMessage('§eAccount identity changed; reopen the transfer menu.');
        return false;
      }
      continue;
    }
    if (!amountForm.formValues || !allowed()) return false;
    if (platform.account(player) !== senderId) {
      player.sendMessage('§eAccount identity changed; reopen the transfer menu.');
      return false;
    }
    const freshSender = platform.engine.getAccount(senderId);
    const freshRecipient = platform.engine.getAccount(chosen.accountId);
    if (!freshSender || !freshRecipient || freshRecipient.displayName !== chosen.rawDisplayName) {
      player.sendMessage('§eRecipient identity changed; reopen the transfer menu.');
      return false;
    }
    if (freshSender.revision !== senderRevision || freshRecipient.revision !== recipientRevision) {
      player.sendMessage('§eBalances changed; reopen the transfer menu to review a fresh quote.');
      return false;
    }
    const rawAmount = typeof amountForm.formValues[0] === 'string' ? amountForm.formValues[0] : '';
    const validation = validateIntegerText(rawAmount, 1, sender.coins, 'Transfer amount');
    if (!validation.valid) { player.sendMessage(`§c${validation.error}`); return false; }
    const amount = validation.value!;
    const afterCoins = sender.coins - amount;
    const confirmRes = await buildConfirm({
      area: 'Bank',
      screen: 'Confirm transfer',
      lines: [
        `Recipient: ${tone('value', chosen.label)}`,
        `Transfer amount: ${tone('value', `${amount.toLocaleString()} coins`)}`,
        'Transfer fee: 0 coins',
        `Balance after transfer: ${tone('value', `${afterCoins.toLocaleString()} coins`)}`,
        '',
        tone('muted', `${chosen.label} receives available coins, even while offline.`),
      ],
      confirmLabel: `Send ${amount.toLocaleString()} coins`,
      summary: {
        caption: `Send to ${chosen.label}`,
        headline: `${amount.toLocaleString()} coins`,
        note: `${chosen.label} can receive coins while offline.`,
      },
      facts: [
        ['Recipient', chosen.label],
        ['Transfer amount', `${amount.toLocaleString()} coins`],
        ['Transfer fee', '0 coins'],
        ['Balance after transfer', `${afterCoins.toLocaleString()} coins`],
      ],
    }).show(player);
    if (confirmRes.canceled || confirmRes.selection === undefined) return false;
    if (!allowed()) return false;
    if (platform.account(player) !== senderId) {
      player.sendMessage('§eAccount identity changed; reopen the transfer menu.');
      return false;
    }
    if (confirmRes.selection === 1) continue;
    if (confirmRes.selection !== 0) return false;
    if (platform.engine.getAccount(chosen.accountId)?.displayName !== chosen.rawDisplayName) {
      player.sendMessage('§eAccount identity changed; reopen the transfer menu.');
      return false;
    }
    const result = platform.engine.transferCoins(senderId, chosen.accountId, amount, requestId,
      { sender: senderRevision, recipient: recipientRevision });
    if (!result.ok) { player.sendMessage(`§c[Central Bank] ${result.error.message}`); return false; }
    playTransactionSuccessFeedback(player, platform, { opId: result.value.opId, accountId: senderId }, { sound: 'random.orb' });
    player.sendMessage(`§a[Central Bank] Sent ${result.value.amountCoins.toLocaleString()} coins to ${chosen.label}. Available: ${result.value.senderAvailableCoins.toLocaleString()} coins.`);
    return false;
  }
  return false;
}
