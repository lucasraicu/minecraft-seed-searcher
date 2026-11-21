import { world, system, Player, ItemStack, EntityInventoryComponent } from '@minecraft/server';
import { InventoryPort, ItemSupportCheck, ItemDeliveryResult } from '../core/ports.js';
import { ItemPreview } from '../core/types.js';

interface ActiveBinding {
  slot: number;
  tick: number;
  item: ItemStack;
}

export class MinecraftInventory implements InventoryPort<ItemStack> {
  private activeBindings = new Map<string, ActiveBinding>();

  selectStack(holderId: string, slot: number): ItemStack {
    const player = this.getPlayer(holderId);
    const inv = player.getComponent('inventory') as EntityInventoryComponent | undefined;
    if (!inv || !inv.container) throw new Error('Player inventory container unavailable');
    const item = inv.container.getItem(slot);
    if (!item) throw new Error(`No item at slot ${slot}`);
    const cloned = item.clone();
    this.activeBindings.set(holderId, {
      slot,
      tick: system.currentTick,
      item: cloned
    });
    return cloned;
  }

  private getPlayer(holderId: string): Player {
    const player = world.getAllPlayers().find(p => p.id === holderId);
    if (!player) throw new Error(`Player with ID ${holderId} not found`);
    return player;
  }

  private isOrdinaryDiamond(item: ItemStack): boolean {
    if (item.typeId !== 'minecraft:diamond') return false;
    if (item.nameTag !== undefined && item.nameTag !== '') return false;
    const lore = item.getLore();
    if (lore && lore.length > 0) return false;
    const dpIds = item.getDynamicPropertyIds();
    if (dpIds && dpIds.length > 0) return false;
    const enchantComp = item.getComponent('enchantable') as any;
    if (enchantComp && enchantComp.getEnchantments && enchantComp.getEnchantments().length > 0) return false;
    const durabilityComp = item.getComponent('durability') as any;
    if (durabilityComp && durabilityComp.damage > 0) return false;
    return true;
  }

  isSupportedItem(item: ItemStack): ItemSupportCheck {
    if (!item || item.typeId === 'minecraft:air') {
      return { supported: false, reason: 'Air or empty item is not supported' };
    }
    if (item.typeId.includes('shulker_box') || item.typeId.includes('bundle')) {
      const invComp = item.getComponent('inventory') as any;
      if (invComp && invComp.container && invComp.container.size > 0) {
        return { supported: false, reason: 'Nested containers are not supported for listing' };
      }
    }
    return { supported: true };
  }

  createPreview(item: ItemStack): ItemPreview {
    const durability = item.getComponent('durability') as any;
    const enchantable = item.getComponent('enchantable') as any;
    let enchants: string[] | undefined;
    if (enchantable && enchantable.getEnchantments) {
      enchants = enchantable.getEnchantments().map((e: any) => `${e.type.id}:${e.level}`);
    }
    return {
      typeId: item.typeId,
      nameTag: item.nameTag,
      amount: item.amount,
      damage: durability ? durability.damage : undefined,
      maxDamage: durability ? durability.maxDurability : undefined,
      enchantmentsSummary: enchants,
      lore: item.getLore()
    };
  }

  getAvailableCapacity(holderId: string, itemTemplate: ItemStack, requestedCount: number): number {
    const player = this.getPlayer(holderId);
    const inv = player.getComponent('inventory') as EntityInventoryComponent | undefined;
    if (!inv || !inv.container) return 0;
    const maxStack = itemTemplate.maxAmount || 64;
    let space = 0;
    for (let i = 0; i < inv.container.size; i++) {
      const item = inv.container.getItem(i);
      if (!item) {
        space += maxStack;
      } else if (item.isStackableWith(itemTemplate)) {
        space += Math.max(0, maxStack - item.amount);
      }
      if (space >= requestedCount) return requestedCount;
    }
    return space;
  }

  getDiamondCapacity(holderId: string): number {
    const player = this.getPlayer(holderId);
    const inv = player.getComponent('inventory') as EntityInventoryComponent | undefined;
    if (!inv || !inv.container) return 0;
    let space = 0;
    for (let i = 0; i < inv.container.size; i++) {
      const item = inv.container.getItem(i);
      if (!item) {
        space += 64;
      } else if (this.isOrdinaryDiamond(item)) {
        space += Math.max(0, 64 - item.amount);
      }
    }
    return space;
  }

  countDiamonds(holderId: string): number {
    const player = this.getPlayer(holderId);
    const inv = player.getComponent('inventory') as EntityInventoryComponent | undefined;
    if (!inv || !inv.container) return 0;
    let count = 0;
    for (let i = 0; i < inv.container.size; i++) {
      const item = inv.container.getItem(i);
      if (item && this.isOrdinaryDiamond(item)) {
        count += item.amount;
      }
    }
    return count;
  }

  removeDiamonds(holderId: string, count: number): { success: boolean; removedCount: number } {
    if (count <= 0) return { success: true, removedCount: 0 };
    const player = this.getPlayer(holderId);
    const inv = player.getComponent('inventory') as EntityInventoryComponent | undefined;
    if (!inv || !inv.container) return { success: false, removedCount: 0 };
    if (this.countDiamonds(holderId) < count) {
      return { success: false, removedCount: 0 };
    }
    let remaining = count;
    for (let i = 0; i < inv.container.size && remaining > 0; i++) {
      const item = inv.container.getItem(i);
      if (item && this.isOrdinaryDiamond(item)) {
        if (item.amount <= remaining) {
          remaining -= item.amount;
          inv.container.setItem(i, undefined);
        } else {
          item.amount -= remaining;
          inv.container.setItem(i, item);
          remaining = 0;
        }
      }
    }
    return { success: remaining === 0, removedCount: count - remaining };
  }

  addDiamonds(holderId: string, count: number): { success: boolean; addedCount: number } {
    if (count <= 0) return { success: true, addedCount: 0 };
    if (this.getDiamondCapacity(holderId) < count) {
      return { success: false, addedCount: 0 };
    }
    const player = this.getPlayer(holderId);
    const inv = player.getComponent('inventory') as EntityInventoryComponent | undefined;
    if (!inv || !inv.container) return { success: false, addedCount: 0 };
    let remaining = count;
    while (remaining > 0) {
      const chunk = Math.min(remaining, 64);
      const stack = new ItemStack('minecraft:diamond', chunk);
      const rem = inv.container.addItem(stack);
      if (rem && rem.amount > 0) {
        remaining -= (chunk - rem.amount);
        break;
      }
      remaining -= chunk;
    }
    return { success: remaining === 0, addedCount: count - remaining };
  }

  hasItem(holderId: string, itemMatcher: (item: ItemStack) => boolean, count: number): boolean {
    const player = this.getPlayer(holderId);
    const inv = player.getComponent('inventory') as EntityInventoryComponent | undefined;
    if (!inv || !inv.container) return false;
    const binding = this.activeBindings.get(holderId);
    if (binding && binding.tick === system.currentTick && itemMatcher(binding.item)) {
      const actual = inv.container.getItem(binding.slot);
      if (actual && actual.amount >= count) return true;
    }
    let total = 0;
    for (let i = 0; i < inv.container.size; i++) {
      const item = inv.container.getItem(i);
      if (item && itemMatcher(item)) {
        total += item.amount;
        if (total >= count) return true;
      }
    }
    return false;
  }

  removeItem(
    holderId: string,
    matcherOrSlot: number | ((item: ItemStack) => boolean),
    count: number
  ): { success: boolean; item?: ItemStack; errorReason?: string } {
    const player = this.getPlayer(holderId);
    const inv = player.getComponent('inventory') as EntityInventoryComponent | undefined;
    if (!inv || !inv.container) {
      return { success: false, errorReason: 'INVENTORY_UNAVAILABLE' };
    }
    let targetSlot = -1;
    if (typeof matcherOrSlot === 'number') {
      targetSlot = matcherOrSlot;
    } else {
      const binding = this.activeBindings.get(holderId);
      if (binding) {
        if (binding.tick !== system.currentTick) {
          this.activeBindings.delete(holderId);
          return { success: false, errorReason: 'SELECTION_EXPIRED' };
        }
        if (matcherOrSlot(binding.item)) {
          targetSlot = binding.slot;
        }
      }
      if (targetSlot === -1) {
        for (let i = 0; i < inv.container.size; i++) {
          const it = inv.container.getItem(i);
          if (it && matcherOrSlot(it) && it.amount >= count) {
            targetSlot = i;
            break;
          }
        }
      }
    }
    if (targetSlot < 0 || targetSlot >= inv.container.size) {
      return { success: false, errorReason: 'ITEM_NOT_FOUND' };
    }
    const item = inv.container.getItem(targetSlot);
    if (!item || item.amount < count) {
      return { success: false, errorReason: 'INSUFFICIENT_ITEMS' };
    }
    const removed = item.clone();
    removed.amount = count;
    if (item.amount === count) {
      inv.container.setItem(targetSlot, undefined);
    } else {
      item.amount -= count;
      inv.container.setItem(targetSlot, item);
    }
    this.activeBindings.delete(holderId);
    return { success: true, item: removed };
  }

  addItem(holderId: string, item: ItemStack): ItemDeliveryResult<ItemStack> {
    const player = this.getPlayer(holderId);
    const inv = player.getComponent('inventory') as EntityInventoryComponent | undefined;
    if (!inv || !inv.container) {
      return { success: false, overflowCount: item.amount, remainderCount: item.amount, remainderItem: item.clone(), ambiguous: false };
    }
    const toAdd = item.clone();
    const original = toAdd.amount;
    const remainder = inv.container.addItem(toAdd);
    if (!remainder || remainder.amount === 0) {
      return { success: true, overflowCount: 0, deliveredCount: original, remainderCount: 0, ambiguous: false };
    }
    const remCount = remainder.amount;
    return {
      success: remCount < original,
      overflowCount: remCount,
      deliveredCount: original - remCount,
      remainderCount: remCount,
      remainderItem: remainder.clone(),
      ambiguous: false
    };
  }
}
