import { ActionFormData, MessageFormData, ModalFormData } from '@minecraft/server-ui';
import type { Player } from '@minecraft/server';
import type { EconomyPlatform } from './types.js';
import { requireBankAccess } from './bank_access.js';
import { validateIntegerText } from './validation.js';
import { playTransactionSuccessFeedback } from './transaction_feedback.js';

/** Caller owns the menu session; no financial state is held across form awaits. */
export async function handleTransferFlow(player: Player, platform: EconomyPlatform, source: 'teller' | 'card'): Promise<void> {
  const allowed = () => player.isValid && (source === 'teller' ? platform.bank.canUseTeller(player) : platform.bank.cardAllowed(player)) && requireBankAccess(player, platform);
  if (!allowed()) return;
  const senderId = platform.account(player);
  const all = Array.from(platform.engine.getLedger().accounts.values());
  const nameCounts = new Map<string, number>();
  for (const account of all) {
    const key = account.displayName.trim().toLocaleLowerCase();
    nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
  }
  // Never guess between two registered identities with the same display name.
  const recipients = all.filter(account => account.accountId !== senderId && nameCounts.get(account.displayName.trim().toLocaleLowerCase()) === 1)
    .map(account => ({ accountId: account.accountId, displayName: account.displayName }))
    .sort((a,b) => a.displayName.localeCompare(b.displayName));
  if (recipients.length === 0) {
    player.sendMessage('§e[Central Bank] No unambiguous registered recipient is available. Ask an operator to resolve duplicate account names if needed.');return;
  }
  let page = 0;
  for (let step = 0; step < 50; step++) {
    if (!allowed()) return;
    const rows = recipients.slice(page * 10, page * 10 + 10);
    const form = new ActionFormData().title('Transfer coins').body(`Choose a registered player account. Offline accounts can receive coins.\nPage ${page + 1}/${Math.ceil(recipients.length / 10)}`);
    for (const row of rows) form.button(row.displayName);
    const previous = page > 0 ? rows.length : -1;
    if (previous !== -1) form.button('Previous page');
    const next = (page + 1) * 10 < recipients.length ? rows.length + (previous !== -1 ? 1 : 0) : -1;
    if (next !== -1) form.button('Next page');
    form.button('Cancel');
    const choice = await form.show(player);
    if (!allowed() || choice.canceled || choice.selection === undefined) return;
    if (choice.selection === previous) { page--;continue; }
    if (choice.selection === next) { page++;continue; }
    const chosen = rows[choice.selection];
    if (!chosen) return;
    const sender = platform.engine.getAccount(senderId), recipient = platform.engine.getAccount(chosen.accountId);
    if (!sender || !recipient || recipient.displayName !== chosen.displayName) { player.sendMessage('§eRecipient identity changed; reopen the transfer menu.');return; }
    const senderRevision = sender.revision, recipientRevision = recipient.revision;
    const requestId = String((sender.lastTransferSequence ?? 0) + 1);
    const amountForm = await new ModalFormData().title(`Send to ${chosen.displayName}`)
      .textField(`Amount in whole coins (available ${sender.coins})`, 'Coins').show(player);
    if (!allowed() || amountForm.canceled || !amountForm.formValues) return;
    const validation = validateIntegerText(typeof amountForm.formValues[0] === 'string' ? amountForm.formValues[0] : '', 1, sender.coins, 'Transfer amount');
    if (!validation.valid) { player.sendMessage(`§c${validation.error}`);return; }
    const amount = validation.value!;
    const confirmation = await new MessageFormData().title('Confirm transfer')
      .body(`Send ${amount} coins to ${chosen.displayName}?\nTransfer fee: 0 coins.\nThe recipient receives available coins, including while offline.`)
      .button1('Send coins').button2('Cancel').show(player);
    if (!allowed() || confirmation.canceled || confirmation.selection !== 0) return;
    if (platform.account(player) !== senderId || platform.engine.getAccount(chosen.accountId)?.displayName !== chosen.displayName) {
      player.sendMessage('§eAccount identity changed; reopen the transfer menu.');return;
    }
    const result = platform.engine.transferCoins(senderId, chosen.accountId, amount, requestId,
      { sender: senderRevision, recipient: recipientRevision });
    if (!result.ok) { player.sendMessage(`§c[Central Bank] ${result.error.message}`);return; }
    playTransactionSuccessFeedback(player, platform, { opId: result.value.opId, accountId: senderId }, { sound: 'random.orb' });
    player.sendMessage(`§a[Central Bank] Sent ${result.value.amountCoins} coins to ${chosen.displayName}. Available: ${result.value.senderAvailableCoins} coins.`);
    return;
  }
}
