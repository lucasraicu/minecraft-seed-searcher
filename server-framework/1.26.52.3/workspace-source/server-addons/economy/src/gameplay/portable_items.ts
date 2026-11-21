import { EquipmentSlot, ItemLockMode, ItemStack, system, world, type Player } from "@minecraft/server";
import type { EconomyPlatform } from './types.js';
import { bindUnboundBankCards } from './bank_access.js';

const ACCESS_ITEMS: readonly string[] = Object.freeze(["economy:bank_card", "ba:advancements_book", "effect99:key"]);
const PORTABLE_ITEMS = new Set([...ACCESS_ITEMS, "economy:bounty_compass"]);

export function isPortableItem(item: { typeId: string } | undefined): boolean {
  return Boolean(item && PORTABLE_ITEMS.has(item.typeId));
}

export function protectPortableItem(item: ItemStack | undefined): boolean {
  if (!item || !isPortableItem(item)) return false;
  if (item.lockMode === ItemLockMode.inventory && item.keepOnDeath) return false;
  item.lockMode = ItemLockMode.inventory;
  item.keepOnDeath = true;
  return true;
}

export function protectPlayerPortableItems(player: Player): void {
  try {
    if (!player.isValid) return;
    const inventory = player.getComponent("minecraft:inventory")?.container;
    if (inventory) {
      for (let slot = 0; slot < inventory.size; slot++) {
        const item = inventory.getItem(slot);
        if (protectPortableItem(item)) inventory.setItem(slot, item);
      }
    }
    const equipment = player.getComponent("minecraft:equippable");
    const offhand = equipment?.getEquipment(EquipmentSlot.Offhand);
    if (equipment && protectPortableItem(offhand)) equipment.setEquipment(EquipmentSlot.Offhand, offhand);
  } catch {
    // Disconnected players are checked again on their next spawn.
  }
}

/** Issue missing access items in empty slots only; never drop or replace stock. */
export function ensurePlayerPortableItems(player: Player): void {
  try {
    if (!player.isValid) return;
    const inventory = player.getComponent("minecraft:inventory")?.container;
    if (!inventory) return;
    const present = new Set<string>();
    const emptySlots: number[] = [];
    for (let slot = 0; slot < inventory.size; slot++) {
      const item = inventory.getItem(slot);
      if (!item) emptySlots.push(slot);
      else if (isPortableItem(item)) present.add(item.typeId);
    }
    const offhand = player.getComponent("minecraft:equippable")?.getEquipment(EquipmentSlot.Offhand);
    if (isPortableItem(offhand)) present.add(offhand!.typeId);
    for (const typeId of ACCESS_ITEMS) {
      if (present.has(typeId)) continue;
      const slot = emptySlots.shift();
      if (slot === undefined) break; // Retry after space is available.
      // Construct each type separately so one unavailable addon cannot block the others.
      try {
        const item = new ItemStack(typeId, 1);
        protectPortableItem(item);
        inventory.setItem(slot, item);
        const written = inventory.getItem(slot);
        if (written?.typeId === typeId && written.lockMode === ItemLockMode.inventory && written.keepOnDeath) {
          console.warn(`[PORTABLE_ITEMS] ${JSON.stringify({ player: player.name, issued: typeId, protected: true, keepOnDeath: true })}`);
        }
      } catch {
        emptySlots.unshift(slot);
      }
    }
  } catch {
    // A disconnect or inaccessible inventory is retried on the next update.
  }
}

function refreshPortableItems(player: Player, platform?: EconomyPlatform): void {
  protectPlayerPortableItems(player);
  ensurePlayerPortableItems(player);
  if (platform?.engine.getConfig?.()?.storageBackend === 'cow') {
    try {
      const accountId = platform.account(player);
      if (platform.engine.getAccount(accountId)?.bankCardActivated) bindUnboundBankCards(player, accountId);
    } catch { /* Inventory/session not ready; next refresh retries without granting access. */ }
  }
}

export function installPortableItemProtection(platform?: EconomyPlatform): void {
  world.afterEvents.playerSpawn.subscribe(({ player }) => {
    system.run(() => refreshPortableItems(player, platform));
  });
  world.afterEvents.playerInventoryItemChange.subscribe(({ player }) => {
    system.run(() => refreshPortableItems(player, platform));
  });
  // Upgrade existing items on hot reload and catch offhand changes too.
  system.runInterval(() => {
    for (const player of world.getAllPlayers()) refreshPortableItems(player, platform);
  }, 20);
  for (const player of world.getAllPlayers()) refreshPortableItems(player, platform);
}
