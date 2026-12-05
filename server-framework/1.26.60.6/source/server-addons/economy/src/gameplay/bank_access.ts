import { EquipmentSlot, type Player } from '@minecraft/server';
import type { EconomyPlatform } from './types.js';

export const BANK_CARD_OWNER_PROPERTY = 'economy:card_owner';

/** The account comes from the server identity binding, never the card's text. */
export function hasAccountBankCard(player: Player, accountId: string): boolean {
  try {
    const owns = (item: { typeId: string; getDynamicProperty(name: string): unknown } | undefined) =>
      item?.typeId === 'economy:bank_card' && item.getDynamicProperty(BANK_CARD_OWNER_PROPERTY) === accountId;
    const inventory = player.getComponent('minecraft:inventory')?.container;
    if (inventory) for (let slot = 0; slot < inventory.size; slot++) if (owns(inventory.getItem(slot))) return true;
    return owns(player.getComponent('minecraft:equippable')?.getEquipment(EquipmentSlot.Offhand));
  } catch { return false; }
}

/** Bind only unbound replacement cards after a persisted, authenticated activation. */
export function bindUnboundBankCards(player: Player, accountId: string): void {
  const bind = (item: import('@minecraft/server').ItemStack | undefined): boolean => {
    if (item?.typeId !== 'economy:bank_card' || item.getDynamicProperty(BANK_CARD_OWNER_PROPERTY) !== undefined) return false;
    item.setDynamicProperty(BANK_CARD_OWNER_PROPERTY, accountId);
    return true;
  };
  const inventory = player.getComponent('minecraft:inventory')?.container;
  if (inventory) for (let slot = 0; slot < inventory.size; slot++) {
    const item = inventory.getItem(slot);
    if (bind(item)) inventory.setItem(slot, item!);
  }
  const equipment = player.getComponent('minecraft:equippable');
  const offhand = equipment?.getEquipment(EquipmentSlot.Offhand);
  if (equipment && bind(offhand)) equipment.setEquipment(EquipmentSlot.Offhand, offhand!);
}

export function requireBankAccess(player: Player, platform: EconomyPlatform): boolean {
  // Existing schema2 tests/reference mode are not a grandfathering policy for the selected runtime.
  if (platform.engine.getConfig?.()?.storageBackend !== 'cow') return true;
  const accountId = platform.account(player);
  if(platform.engine.isAccountFenced?.(accountId)) {
    player.sendMessage('§e[Central Bank] Your account has unresolved recovery. If you disconnected during combat, your saved consequence must finish first; contact an operator if it is held.');
    return false;
  }
  if (!platform.engine.getAccount(accountId)?.bankCardActivated) {
    player.sendMessage('§e[Central Bank] Visit a teller and activate your Server Card for free before using this service.');
    return false;
  }
  if (!hasAccountBankCard(player, accountId)) {
    player.sendMessage('§e[Central Bank] Carry your activated Server Card anywhere in your inventory or offhand. Ask an operator for a replacement if you lost it.');
    return false;
  }
  return true;
}
