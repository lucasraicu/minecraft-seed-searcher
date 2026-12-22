import {canFitCheckout} from '../../src/core/inventory_capacity.js';
/**
 * Central Bank & Player Economy - Mock Ports for Testing
 * In-memory test doubles implementing exact contracts for storage, inventory, and escrow.
 */

import type { EscrowPort, InventoryPort, ItemDeliveryResult, ItemSupportCheck, StoragePort } from '../../src/core/ports.js';
import type { ItemPreview } from '../../src/core/types.js';

export interface MockItemStack {
  id: string;
  typeId: string;
  amount: number;
  nameTag?: string;
  damage?: number;
  maxDamage?: number;
  enchantments?: { id: string; level: number }[];
  lore?: string[];
  customTags?: Record<string, unknown>;
}

export class MockStoragePort implements StoragePort {
  public shards = new Map<string, string>();
  public failSaves = false;

  public loadShard(key: string): string | null {
    return this.shards.get(key) ?? null;
  }

  public saveShard(key: string, data: string): void {
    if (this.failSaves) {
      throw new Error('Simulated storage save failure');
    }
    this.shards.set(key, data);
  }

  public deleteShard(key: string): void {
    this.shards.delete(key);
  }

  public listShardKeys(prefix = ''): string[] {
    const keys: string[] = [];
    for (const key of this.shards.keys()) {
      if (key.startsWith(prefix)) {
        keys.push(key);
      }
    }
    return keys;
  }

  public clear(): void {
    this.shards.clear();
  }
}

export class MockEscrowPort implements EscrowPort<MockItemStack> {
  public storage = new Map<string, MockItemStack>();
  public failWithdraw = false;
  public failDeposit = false;
  public domains = new Map<string, string>();
  public owns(key:string,stallId:string):boolean{return this.domains.get(key)===stallId;}
  public reserve(key: string, stallId: string): void {
    if (this.domains.has(key) || this.storage.has(key)) throw new Error('Duplicate reservation');
    this.domains.set(key, stallId);
  }
  public release(key: string): void {
    if (this.storage.has(key)) throw new Error('Cannot release occupied storage');
    this.domains.delete(key);
  }
  public isStallEmpty(stallId: string): boolean { return !Array.from(this.domains.values()).includes(stallId); }


  public deposit(slotKey: string, item: MockItemStack): void {
    if (this.failDeposit) {
      throw new Error('Simulated escrow deposit failure');
    }
    this.storage.set(slotKey, this.cloneItem(item));
  }

  public withdraw(slotKey: string): MockItemStack {
    if (this.failWithdraw) {
      throw new Error('Simulated escrow withdrawal failure');
    }
    const item = this.storage.get(slotKey);
    if (!item) {
      throw new Error(`Escrow slot '${slotKey}' is empty`);
    }
    this.storage.delete(slotKey);
    return item;
  }

  public peek(slotKey: string): MockItemStack | undefined {
    const item = this.storage.get(slotKey);
    return item ? this.cloneItem(item) : undefined;
  }

  public has(slotKey: string): boolean {
    return this.storage.has(slotKey);
  }

  public cloneItem(item: MockItemStack): MockItemStack {
    return {
      id: item.id,
      typeId: item.typeId,
      amount: item.amount,
      nameTag: item.nameTag,
      damage: item.damage,
      maxDamage: item.maxDamage,
      enchantments: item.enchantments ? item.enchantments.map((e) => ({ ...e })) : undefined,
      lore: item.lore ? [...item.lore] : undefined,
      customTags: item.customTags ? JSON.parse(JSON.stringify(item.customTags)) : undefined,
    };
  }
}

export interface PlayerInventoryState {
  diamonds: number;
  items: MockItemStack[];
  capacitySlots: number;
}

export class MockInventoryPort implements InventoryPort<MockItemStack> {
  public inventories = new Map<string, PlayerInventoryState>();
  public unsupportedTypeIds = new Set<string>(['minecraft:bedrock', 'minecraft:barrier']);
  public throwOnAddItem = false;
  public throwOnAddDiamonds = false;
  public failDiamondRemoval = false;
  public partialAddCount?: number;
  public sideeffectThenThrow = false;
  public throwOnRemoveItem = false;
  public omitRemainderItem = false;
  public corruptRemainderCount?: number;

  public getOrCreateInventory(holderId: string): PlayerInventoryState {
    let inv = this.inventories.get(holderId);
    if (!inv) {
      inv = {
        diamonds: 0,
        items: [],
        capacitySlots: 36,
      };
      this.inventories.set(holderId, inv);
    }
    return inv;
  }

  public isSupportedItem(item: MockItemStack): ItemSupportCheck {
    if (this.unsupportedTypeIds.has(item.typeId)) {
      return { supported: false, reason: `Item type ${item.typeId} is restricted` };
    }
    return { supported: true };
  }

  public describeExactItem(item:MockItemStack):{identity:string;count:number;nativeMaxStack:number} {
    return {identity:JSON.stringify({...this.createPreview(item),amount:1,customTags:item.customTags}),count:item.amount,nativeMaxStack:item.typeId.includes('shield')||item.typeId.includes('sword')||item.typeId==='minecraft:potion'?1:64};
  }

  public createPreview(item: MockItemStack): ItemPreview {
    return {
      typeId: item.typeId,
      nameTag: item.nameTag,
      amount: item.amount,
      damage: item.damage,
      maxDamage: item.maxDamage,
      enchantmentsSummary: item.enchantments?.map((e) => `${e.id} ${e.level}`),
      lore: item.lore,
    };
  }

  public canReceiveItems(holderId:string,items:readonly MockItemStack[]):boolean {
    const inventory=this.getOrCreateInventory(holderId),slots:Array<MockItemStack|undefined>=[...inventory.items];
    for(let diamonds=inventory.diamonds;diamonds>0;diamonds-=64)slots.push({id:'capacity_diamond',typeId:'minecraft:diamond',amount:Math.min(64,diamonds)});
    if(slots.length>inventory.capacitySlots)return false;while(slots.length<inventory.capacitySlots)slots.push(undefined);
    return canFitCheckout(slots,items,{amount:item=>item.amount,maximum:item=>this.describeExactItem(item).nativeMaxStack,stackable:(left,right)=>this.describeExactItem(left).nativeMaxStack>1&&this.describeExactItem(left).identity===this.describeExactItem(right).identity});
  }

  public getAvailableCapacity(holderId: string, itemTemplate: MockItemStack, requestedCount: number): number {
    const inv = this.getOrCreateInventory(holderId);
    // Calculate capacity based on free slots and stackability
    const occupiedSlots = inv.items.length + (inv.diamonds > 0 ? 1 : 0);
    const freeSlots = Math.max(0, inv.capacitySlots - occupiedSlots);
    const maxStack = 64;

    // Check existing stacks of same type
    let existingStackSpace = 0;
    for (const it of inv.items) {
      if (it.typeId === itemTemplate.typeId && it.nameTag === itemTemplate.nameTag) {
        existingStackSpace += Math.max(0, maxStack - it.amount);
      }
    }

    const totalCapacity = existingStackSpace + freeSlots * maxStack;
    return Math.min(requestedCount, totalCapacity);
  }

  public getDiamondCapacity(holderId: string): number {
    const inv = this.getOrCreateInventory(holderId);
    const occupiedSlots = inv.items.length + (inv.diamonds > 0 ? 1 : 0);
    const freeSlots = Math.max(0, inv.capacitySlots - occupiedSlots);
    const existingDiamondSpace = inv.diamonds > 0 ? (64 - (inv.diamonds % 64)) % 64 : 0;
    return existingDiamondSpace + freeSlots * 64;
  }

  public countDiamonds(holderId: string): number {
    const inv = this.getOrCreateInventory(holderId);
    return inv.diamonds;
  }

  public removeDiamonds(holderId: string, count: number): { success: boolean; removedCount: number } {
    if (this.failDiamondRemoval) {
      return { success: false, removedCount: 0 };
    }
    const inv = this.getOrCreateInventory(holderId);
    if (inv.diamonds < count) {
      return { success: false, removedCount: 0 };
    }
    inv.diamonds -= count;
    return { success: true, removedCount: count };
  }

  public addDiamonds(holderId: string, count: number): { success: boolean; addedCount: number } {
    if (this.throwOnAddDiamonds) {
      throw new Error('Injected crash during diamond delivery');
    }
    const inv = this.getOrCreateInventory(holderId);
    const capacity = this.getDiamondCapacity(holderId);
    if (capacity < count) {
      return { success: false, addedCount: 0 };
    }
    inv.diamonds += count;
    return { success: true, addedCount: count };
  }

  public hasItem(holderId: string, itemMatcher: (item: MockItemStack) => boolean, count: number): boolean {
    const inv = this.getOrCreateInventory(holderId);
    let total = 0;
    for (const it of inv.items) {
      if (itemMatcher(it)) {
        total += it.amount;
      }
    }
    return total >= count;
  }

  public removeItem(
    holderId: string,
    matcherOrSlot: number | ((item: MockItemStack) => boolean),
    count: number
  ): {
    success: boolean;
    item?: MockItemStack;
    errorReason?: string;
  } {
    if (this.throwOnRemoveItem) {
      throw new Error('Simulated exception during removeItem');
    }
    const inv = this.getOrCreateInventory(holderId);
    let targetIndex = -1;

    if (typeof matcherOrSlot === 'number') {
      targetIndex = matcherOrSlot;
    } else {
      targetIndex = inv.items.findIndex(matcherOrSlot);
    }

    if (targetIndex < 0 || targetIndex >= inv.items.length) {
      return { success: false, errorReason: 'Item not found in inventory' };
    }

    const item = inv.items[targetIndex];
    if (item.amount < count) {
      return { success: false, errorReason: `Insufficient stack count (${item.amount} < ${count})` };
    }

    if (item.amount === count) {
      inv.items.splice(targetIndex, 1);
      return { success: true, item };
    } else {
      // Partial stack reduction
      item.amount -= count;
      const extracted: MockItemStack = {
        ...item,
        amount: count,
        enchantments: item.enchantments ? item.enchantments.map((e) => ({ ...e })) : undefined,
        lore: item.lore ? [...item.lore] : undefined,
        customTags: item.customTags ? JSON.parse(JSON.stringify(item.customTags)) : undefined,
      };
      return { success: true, item: extracted };
    }
  }

  public addItem(
    holderId: string,
    item: MockItemStack
  ): ItemDeliveryResult<MockItemStack> {
    if (this.throwOnAddItem) {
      throw new Error('Injected crash/ambiguity during addItem delivery');
    }

    if (this.sideeffectThenThrow) {
      const inv = this.getOrCreateInventory(holderId);
      const deliveryAmt = this.partialAddCount !== undefined ? Math.min(item.amount, this.partialAddCount) : item.amount;
      inv.items.push({
        ...item,
        amount: deliveryAmt,
        enchantments: item.enchantments ? item.enchantments.map((e) => ({ ...e })) : undefined,
        lore: item.lore ? [...item.lore] : undefined,
        customTags: item.customTags ? JSON.parse(JSON.stringify(item.customTags)) : undefined,
      });
      throw new Error('Sideeffect-then-throw: injected exception after modifying external inventory');
    }

    const inv = this.getOrCreateInventory(holderId);
    const capacity = this.getAvailableCapacity(holderId, item, item.amount);

    if (this.partialAddCount !== undefined && this.partialAddCount < item.amount) {
      const deliveredCount = Math.min(capacity, this.partialAddCount);
      const remainderCount = item.amount - deliveredCount;
      if (deliveredCount > 0) {
        inv.items.push({
          ...item,
          amount: deliveredCount,
          enchantments: item.enchantments ? item.enchantments.map((e) => ({ ...e })) : undefined,
          lore: item.lore ? [...item.lore] : undefined,
          customTags: item.customTags ? JSON.parse(JSON.stringify(item.customTags)) : undefined,
        });
      }
      return {
        success: false,
        overflowCount: remainderCount,
        deliveredCount,
        remainderCount,
        remainderItem: this.omitRemainderItem
          ? undefined
          : {
              ...item,
              amount: this.corruptRemainderCount !== undefined ? this.corruptRemainderCount : remainderCount,
              enchantments: item.enchantments ? item.enchantments.map((e) => ({ ...e })) : undefined,
              lore: item.lore ? [...item.lore] : undefined,
              customTags: item.customTags ? JSON.parse(JSON.stringify(item.customTags)) : undefined,
            },
        errorReason: 'Partial delivery: only partial capacity/limit satisfied',
      };
    }

    if (capacity < item.amount) {
      const remainderCount = item.amount - capacity;
      return {
        success: false,
        overflowCount: remainderCount,
        deliveredCount: 0,
        remainderCount,
        errorReason: 'Not enough inventory slots/capacity',
      };
    }

    inv.items.push({
      ...item,
      enchantments: item.enchantments ? item.enchantments.map((e) => ({ ...e })) : undefined,
      lore: item.lore ? [...item.lore] : undefined,
      customTags: item.customTags ? JSON.parse(JSON.stringify(item.customTags)) : undefined,
    });
    return { success: true, overflowCount: 0, deliveredCount: item.amount, remainderCount: 0 };
  }
}
