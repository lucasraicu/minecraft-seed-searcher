import {
  world,
  system,
  Player,
  ItemStack,
  EntityInventoryComponent,
  ItemDurabilityComponent,
  ItemEnchantableComponent
} from '@minecraft/server';
import { InventoryPort, ItemSupportCheck, ItemDeliveryResult } from '../core/ports.js';
import { ItemPreview } from '../core/types.js';

interface ActiveBinding {
  slot: number;
  tick: number;
  handle: ItemStack;
}

export class MinecraftInventory implements InventoryPort<ItemStack> {
  private activeBindings = new Map<string, ActiveBinding>();

  private getPlayer(holderId: string): Player {
    if (!holderId || typeof holderId !== 'string') {
      throw new Error('Invalid holderId: account ID must be a non-empty string');
    }
    const matching: Player[] = [];
    for (const p of world.getAllPlayers()) {
      if (p.getDynamicProperty('bedrock_econ:account_id') === holderId) {
        matching.push(p);
      }
    }
    if (matching.length === 0) {
      throw new Error(`Player with account ID ${holderId} not found`);
    }
    if (matching.length > 1) {
      throw new Error(`Duplicate players found for account ID ${holderId}`);
    }
    const player = matching[0];

    const worldPlayerId = world.getDynamicProperty(`bedrock_econ:account_binding:${holderId}`);
    if (typeof worldPlayerId === 'string' && worldPlayerId !== player.id) {
      throw new Error(`Conflicting world reverse binding for account ${holderId}`);
    }
    const worldAccountId = world.getDynamicProperty(`bedrock_econ:player_binding:${player.id}`);
    if (typeof worldAccountId === 'string' && worldAccountId !== holderId) {
      throw new Error(`Conflicting world reverse binding for player ${player.id}`);
    }
    return player;
  }

  private isOrdinaryDiamond(item: ItemStack): boolean {
    if (!item || item.typeId !== 'minecraft:diamond') return false;
    if (item.nameTag !== undefined && item.nameTag !== '') return false;
    const lore = item.getLore();
    if (lore && lore.length > 0) return false;
    const dpIds = item.getDynamicPropertyIds();
    if (dpIds && dpIds.length > 0) return false;
    const enchantComp = item.getComponent('enchantable') as unknown as ItemEnchantableComponent | undefined;
    if (enchantComp && typeof enchantComp.getEnchantments === 'function') {
      const enchants = enchantComp.getEnchantments();
      if (enchants && enchants.length > 0) return false;
    }
    const durabilityComp = item.getComponent('durability') as unknown as ItemDurabilityComponent | undefined;
    if (durabilityComp && typeof durabilityComp.damage === 'number' && durabilityComp.damage > 0) return false;
    return true;
  }

  selectStack(holderId: string, slot: number): ItemStack {
    const player = this.getPlayer(holderId);
    const inv = player.getComponent('inventory') as unknown as EntityInventoryComponent | undefined;
    if (!inv || !inv.container) throw new Error('Player inventory container unavailable');
    if (slot < 0 || slot >= inv.container.size) {
      throw new Error(`Invalid slot index ${slot}`);
    }
    const item = inv.container.getItem(slot);
    if (!item) throw new Error(`No item at slot ${slot}`);
    const handle = item.clone();
    this.activeBindings.set(holderId, {
      slot,
      tick: system.currentTick,
      handle
    });
    return handle;
  }

  isSupportedItem(item: ItemStack): ItemSupportCheck {
    if (!item || item.typeId === 'minecraft:air') {
      return { supported: false, reason: 'Air or empty item is not supported' };
    }
    if (item.typeId.includes('shulker_box') || item.typeId.includes('bundle')) {
      // Item contents may be opaque to Script API; absence of a component is not proof of emptiness.
      return { supported: false, reason: 'Nested containers (all shulker boxes and bundles, including empty ones) are not qualified for listing' };
    }
    return { supported: true };
  }

  createPreview(item: ItemStack): ItemPreview {
    const durability = item.getComponent('durability') as unknown as ItemDurabilityComponent | undefined;
    const enchantable = item.getComponent('enchantable') as unknown as ItemEnchantableComponent | undefined;
    let enchants: string[] | undefined;
    if (enchantable && typeof enchantable.getEnchantments === 'function') {
      enchants = enchantable.getEnchantments().map(e => {
        const typeId = (e as unknown as { type?: { id?: string } })?.type?.id ?? 'unknown';
        return `${typeId}:${e.level}`;
      });
    }
    return {
      typeId: item.typeId,
      nameTag: item.nameTag,
      amount: item.amount,
      damage: durability ? durability.damage : undefined,
      enchantmentsSummary: enchants,
      lore: item.getLore()
    };
  }

  getAvailableCapacity(holderId: string, itemTemplate: ItemStack, requestedCount: number): number {
    const player = this.getPlayer(holderId);
    const inv = player.getComponent('inventory') as unknown as EntityInventoryComponent | undefined;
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
    const inv = player.getComponent('inventory') as unknown as EntityInventoryComponent | undefined;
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
    const inv = player.getComponent('inventory') as unknown as EntityInventoryComponent | undefined;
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
    const inv = player.getComponent('inventory') as unknown as EntityInventoryComponent | undefined;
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
    const inv = player.getComponent('inventory') as unknown as EntityInventoryComponent | undefined;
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
    if (count <= 0) return true;
    const player = this.getPlayer(holderId);
    const inv = player.getComponent('inventory') as unknown as EntityInventoryComponent | undefined;
    if (!inv || !inv.container) return false;
    const binding = this.activeBindings.get(holderId);
    if (binding && binding.tick === system.currentTick && itemMatcher(binding.handle)) {
      const actual = inv.container.getItem(binding.slot);
      if (actual && (actual.isStackableWith(binding.handle) || (actual.maxAmount === 1 && actual.typeId === binding.handle.typeId)) && actual.amount >= count) {
        return true;
      }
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
    if (count <= 0) {
      return { success: false, errorReason: 'INVALID_COUNT' };
    }
    const player = this.getPlayer(holderId);
    const inv = player.getComponent('inventory') as unknown as EntityInventoryComponent | undefined;
    if (!inv || !inv.container) {
      return { success: false, errorReason: 'INVENTORY_UNAVAILABLE' };
    }
    let targetSlot = -1;
    let expectedHandle: ItemStack | undefined;
    if (typeof matcherOrSlot === 'number') {
      targetSlot = matcherOrSlot;
    } else {
      const binding = this.activeBindings.get(holderId);
      if (!binding) {
        return { success: false, errorReason: 'NO_ACTIVE_BINDING' };
      }
      if (binding.tick !== system.currentTick) {
        this.activeBindings.delete(holderId);
        return { success: false, errorReason: 'SELECTION_EXPIRED' };
      }
      if (!matcherOrSlot(binding.handle)) {
        return { success: false, errorReason: 'MATCHER_MISMATCH' };
      }
      targetSlot = binding.slot;
      expectedHandle = binding.handle;
    }
    this.activeBindings.delete(holderId);
    if (targetSlot < 0 || targetSlot >= inv.container.size) {
      return { success: false, errorReason: 'ITEM_NOT_FOUND' };
    }
    const currentStack = inv.container.getItem(targetSlot);
    if (!currentStack) {
      return { success: false, errorReason: 'SLOT_EMPTY' };
    }
    if (expectedHandle) {
      if (currentStack.typeId !== expectedHandle.typeId ||
          (!currentStack.isStackableWith(expectedHandle) && currentStack.maxAmount !== 1)) {
        return { success: false, errorReason: 'SLOT_MUTATED' };
      }
    }
    if (currentStack.amount < count) {
      return { success: false, errorReason: 'INSUFFICIENT_ITEMS' };
    }
    const removedPayload = currentStack.clone();
    removedPayload.amount = count;
    if (currentStack.amount === count) {
      inv.container.setItem(targetSlot, undefined);
    } else {
      currentStack.amount -= count;
      inv.container.setItem(targetSlot, currentStack);
    }
    return { success: true, item: removedPayload };
  }

  addItem(holderId: string, item: ItemStack): ItemDeliveryResult<ItemStack> {
    if (!item || item.amount <= 0) {
      return { success: true, overflowCount: 0, deliveredCount: 0, remainderCount: 0, ambiguous: false };
    }
    const player = this.getPlayer(holderId);
    const inv = player.getComponent('inventory') as unknown as EntityInventoryComponent | undefined;
    if (!inv || !inv.container) {
      return {
        success: false,
        overflowCount: item.amount,
        deliveredCount: 0,
        remainderCount: item.amount,
        remainderItem: item.clone(),
        ambiguous: false
      };
    }
    const original = item.amount;
    const capacity = this.getAvailableCapacity(holderId, item, original);
    if (capacity === 0) {
      return {
        success: false,
        overflowCount: original,
        deliveredCount: 0,
        remainderCount: original,
        remainderItem: item.clone(),
        ambiguous: false
      };
    }
    try {
      const toAdd = item.clone();
      const remainder = inv.container.addItem(toAdd);
      if (!remainder || remainder.amount === 0) {
        return {
          success: true,
          overflowCount: 0,
          deliveredCount: original,
          remainderCount: 0,
          ambiguous: false
        };
      }
      const remCount = remainder.amount;
      const delivered = original - remCount;
      return {
        success: false,
        overflowCount: remCount,
        deliveredCount: delivered,
        remainderCount: remCount,
        remainderItem: remainder.clone(),
        ambiguous: false
      };
    } catch (err) {
      return {
        success: false,
        overflowCount: original,
        deliveredCount: 0,
        remainderCount: original,
        remainderItem: item.clone(),
        errorReason: err instanceof Error ? err.message : String(err),
        ambiguous: true
      };
    }
  }
}
