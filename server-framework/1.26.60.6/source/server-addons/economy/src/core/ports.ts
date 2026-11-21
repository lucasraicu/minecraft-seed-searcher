/**
 * Central Bank & Player Economy - External Ports
 * Strongly-typed synchronous interfaces isolating the core domain logic
 * from Minecraft runtime (ItemStacks, entities, world properties, UI).
 */

import type { ItemPreview } from './types.js';

export interface ItemSupportCheck {
  readonly supported: boolean;
  readonly reason?: string;
}

/** A registered staff chest uses the same audited Treasury deposit operation as
 * operator inventory. The native adapter must recheck the exact manifest before
 * removal and prove the removed count, or throw on an uncertain write. */
export interface RoyalDiamondSource {
  readonly sourceId:string;
  inspect():{readonly diamonds:number;readonly manifest:string};
  removeDiamonds(count:number,expectedManifest:string):{readonly success:boolean;readonly removedCount:number};
}

export interface ItemDeliveryResult<TItem = unknown> {
  readonly success: boolean;
  readonly overflowCount: number;
  readonly deliveredCount?: number;
  readonly remainderCount?: number;
  readonly remainderItem?: TItem;
  readonly errorReason?: string;
  readonly ambiguous?: boolean;
}

export interface InventoryPort<TItem> {
  selectionEvidence?(item:TItem):{identity:string;slots:Array<{slot:number;count:number}>}|undefined;
  /** Readable identity plus real native limits; actual handles retain opaque payload. */
  describeExactItem?(item:TItem):{identity:string;count:number;nativeMaxStack:number};
  /** Combined read-only capacity proof; independent checks would reuse empty slots. */
  canReceiveItems?(holderId:string,items:readonly TItem[]):boolean;
  /**
   * Verifies if an item is eligible for economy listing.
   * Unsupported items are rejected BEFORE removal from inventory.
   */
  isSupportedItem(item: TItem): ItemSupportCheck;

  /**
   * Produces a lightweight, serializable preview for UI displays.
   */
  createPreview(item: TItem): ItemPreview;

  /**
   * Returns how many units of itemTemplate can safely fit in the inventory.
   * Must qualify capacity BEFORE removing coins or escrowed items.
   */
  getAvailableCapacity(holderId: string, itemTemplate: TItem, requestedCount: number): number;

  /**
   * Capacity check specifically for standard Minecraft diamonds.
   */
  getDiamondCapacity(holderId: string): number;

  /**
   * Counts ordinary un-renamed diamonds in the inventory.
   */
  countDiamonds(holderId: string): number;

  /**
   * Removes diamonds from inventory.
   */
  removeDiamonds(holderId: string, count: number): { success: boolean; removedCount: number };

  /**
   * Adds diamonds to inventory without ground drops.
   */
  addDiamonds(holderId: string, count: number): { success: boolean; addedCount: number };

  /**
   * Checks whether the holder has at least `count` matching items.
   */
  hasItem(holderId: string, itemMatcher: (item: TItem) => boolean, count: number): boolean;

  /**
   * Removes item from holder inventory.
   * Returns the actual item handle for escrow deposit.
   */
  removeItem(
    holderId: string,
    matcherOrSlot: number | ((item: TItem) => boolean),
    count: number
  ): {
    success: boolean;
    item?: TItem;
    errorReason?: string;
  };

  /**
   * Adds item directly into holder inventory.
   * NEVER drops items to ground.
   * Distinguishes known delivered/remainder from ambiguous effects.
   */
  addItem(holderId: string, item: TItem): ItemDeliveryResult<TItem>;
}

/** Reserve rejected before any journal or item mutation because its domain is full. */
export class EscrowCapacityError extends Error {
  constructor(message = 'All 162 slots assigned to this stall are occupied or reserved') {
    super(message);
    this.name = 'EscrowCapacityError';
  }
}

export interface NativeEscrowDeliveryResult {
  readonly status:'DELIVERED'|'NO_EFFECT'|'PARTIAL'|'AMBIGUOUS';
  readonly deliveredCount:number;
  readonly remainderCount:number;
}
export interface NativeEscrowDeliveryPlan {
  readonly manifest:string;
  /** Native container-to-container transfer; any remainder stays in its actual
   * source slot. No detached replacement ItemStack is authorized. */
  execute():NativeEscrowDeliveryResult;
}

export interface EscrowPort<TItem> {
  prepareNativeDelivery?(slotKey:string,accountId:string):NativeEscrowDeliveryPlan;
  owns?(slotKey:string,stallId:string):boolean;
  /** Reserve in this stall's three units BEFORE inventory effects. */
  reserve(slotKey: string, stallId: string): void;
  /** Release only a proven empty reservation after a known delivery. */
  release(slotKey: string): void;
  /** Includes unknown physical stock and unresolved reservations. */
  isStallEmpty(stallId: string): boolean;

  /**
   * Holds the real ItemStack handle in protected escrow storage.
   */
  deposit(slotKey: string, item: TItem): void;

  /**
   * Removes and returns the ItemStack handle from escrow.
   */
  withdraw(slotKey: string): TItem;

  /**
   * Inspects the ItemStack handle in escrow without modifying it.
   */
  peek(slotKey: string): TItem | undefined;

  /**
   * Returns true if an escrow slot exists and contains an item.
   */
  has(slotKey: string): boolean;

  /**
   * Contract to duplicate/clone an item with 100% fidelity
   * (lore, custom tags, enchants, damage, aux).
   */
  cloneItem(item: TItem): TItem;
}

export interface StoragePort {
  /**
   * Synchronously loads a raw shard string by key.
   */
  loadShard(key: string): string | null;

  /**
   * Synchronously saves a raw shard string.
   */
  saveShard(key: string, data: string): void;

  /**
   * Synchronously deletes a shard.
   */
  deleteShard(key: string): void;

  /**
   * Lists all shard keys matching an optional prefix.
   */
  listShardKeys(prefix?: string): string[];
}
