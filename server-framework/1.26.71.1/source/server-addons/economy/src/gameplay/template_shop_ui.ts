import { showConfirm, tone } from './ui/menu.js';
import { ItemStack, EquipmentSlot, type Player } from '@minecraft/server';
import { changeMenuInventory } from '../runtime/menu_inventory.js';
import { FinancialGateway } from '../core/financial_gateway.js';
import { TemplateShop, NETHERITE_TEMPLATE_ITEM, NETHERITE_TEMPLATE_PRICE, type TemplatePurchasePlan } from '../core/template_shop.js';
import type { EconomyPlatform } from './types.js';

/** A vanilla template, delivered to a preflighted empty slot with exact native readback. */
export function prepareTemplatePurchase(player: Player, allowed: () => boolean, receipt: string): TemplatePurchasePlan {
  const container = player.getComponent('minecraft:inventory')?.container;
  if (!container) throw Error('Inventory unavailable');
  let slot = -1;
  for (let i = 0; i < container.size; i++) if (!container.getItem(i)) { slot = i; break; }
  const item = new ItemStack(NETHERITE_TEMPLATE_ITEM, 1);
  item.setLore([`§7Bank purchase: ${receipt}`]);
  return {
    hasCapacity: slot >= 0,
    manifest: receipt,
    deliver() {
      if (slot < 0 || !player.isValid || !allowed() || container.getItem(slot)) return 'NOT_DELIVERED';
      try {
        container.setItem(slot, item);
        const observed = container.getItem(slot);
        return observed?.typeId === NETHERITE_TEMPLATE_ITEM && observed.amount === 1 && observed.getLore().includes(`§7Bank purchase: ${receipt}`) ? 'DELIVERED' : 'AMBIGUOUS';
      } catch {
        return 'AMBIGUOUS';
      }
    },
  };
}

export async function openTemplateShop(player: Player, platform: EconomyPlatform): Promise<void> {
  const account = platform.account(player), bank = JSON.stringify(platform.bank.getState());
  const allowed = () => player.isValid && platform.account(player) === account && JSON.stringify(platform.bank.getState()) === bank && platform.bank.canUseTeller(player);
  if (!allowed()) throw Error('Use a teller in the active bank to buy templates');
  const shop = new TemplateShop(new FinancialGateway(platform.engine));
  const sequence = shop.gateway.nextSequence(shop.issuer(account));
  const pending = shop.record(account);
  if (pending?.phase === 'INTENT') {
    const container = player.getComponent('minecraft:inventory')?.container;
    let matches = 0;
    const inspect = (item: ItemStack | undefined) => {
      if (item?.typeId === NETHERITE_TEMPLATE_ITEM && item.getLore().includes(`§7Bank purchase: ${pending.manifest}`)) matches += item.amount;
    };
    if (container) for (let i = 0; i < container.size; i++) inspect(container.getItem(i));
    inspect(player.getComponent('minecraft:equippable')?.getEquipment(EquipmentSlot.Offhand));
    if (matches === 1 && allowed()) {
      shop.reconcileDelivered(account, pending.manifest, Date.now());
      player.sendMessage('§aYour earlier template delivery was verified. Its saved payment is settled. Reopen the teller to buy another.');
      return;
    }
    throw Error('Your previous template delivery remains held for operator review. No item will be delivered again automatically.');
  }

  const container = player.getComponent('minecraft:inventory')?.container;
  let emptySlots = 0;
  if (container) {
    for (let i = 0; i < container.size; i++) if (!container.getItem(i)) emptySlots++;
  }
  const balanceRes = platform.engine.getBalance(account);
  const availableCoins = balanceRes.ok ? balanceRes.value.coins : (platform.engine.getAccount(account)?.coins ?? 0);
  const remainingCoins = availableCoins - NETHERITE_TEMPLATE_PRICE;
  const inventoryLine = !container
    ? tone('error', 'Inventory space: unavailable (1 empty slot required)')
    : emptySlots > 0
      ? `Inventory space: ${emptySlots} empty ${emptySlots === 1 ? 'slot' : 'slots'} (1 required)`
      : tone('error', 'Inventory space: 0 empty slots (1 required)');

  const response = await showConfirm(player, {
    area: 'Bank',
    screen: 'Buy template',
    lines: [
      `Item: ${tone('value', '1 × Netherite Upgrade Smithing Template')}`,
      `Price: ${tone('value', `${NETHERITE_TEMPLATE_PRICE.toLocaleString()} coins`)}`,
      `Available balance: ${availableCoins.toLocaleString()} coins`,
      availableCoins >= NETHERITE_TEMPLATE_PRICE
        ? `Remaining balance: ${tone('value', `${remainingCoins.toLocaleString()} coins`)}`
        : tone('error', `Remaining balance: short by ${(NETHERITE_TEMPLATE_PRICE - availableCoins).toLocaleString()} coins`),
      inventoryLine,
      '',
      tone('muted', 'Purpose: Upgrades diamond gear to Netherite at a smithing table.'),
    ],
    confirmLabel: `Buy 1 for ${NETHERITE_TEMPLATE_PRICE} coins`,
    summary: {
      caption: 'Netherite Upgrade Template',
      headline: `${NETHERITE_TEMPLATE_PRICE} coins`,
      note: 'Upgrades diamond gear to Netherite at a smithing table.',
    },
    facts: [
      ['Price', `${NETHERITE_TEMPLATE_PRICE} coins`],
      ['Available balance', `${availableCoins.toLocaleString()} coins`],
      ['Remaining balance', availableCoins >= NETHERITE_TEMPLATE_PRICE ? `${remainingCoins.toLocaleString()} coins` : 'Insufficient'],
      ['Inventory space', !container ? 'Unavailable' : `${emptySlots} empty ${emptySlots === 1 ? 'slot' : 'slots'}`],
    ],
  });
  if (response !== 'confirmed') return;
  if (!allowed()) throw Error('Bank access changed; reopen the teller menu');
  const result = await changeMenuInventory(player, () => {
    if (!allowed()) throw Error('Bank access changed; reopen the teller menu');
    return shop.purchase(account, sequence, prepareTemplatePurchase(player, allowed, `template:${account}:${sequence}`), Date.now());
  });
  player.sendMessage(
    result.phase === 'DELIVERED'
      ? `§aPurchased one Netherite Upgrade Smithing Template for ${NETHERITE_TEMPLATE_PRICE} coins.`
      : `§eNo template was delivered; your ${NETHERITE_TEMPLATE_PRICE} coins were returned.`
  );
}
