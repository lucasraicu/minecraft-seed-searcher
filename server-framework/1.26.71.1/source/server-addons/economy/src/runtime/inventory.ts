import {gameplayPlayers} from './map_surveyor_identity.js';
import {displaySampleIdentity} from './display_sample_identity.js';
import {canFitCheckout} from '../core/inventory_capacity.js';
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
  group?:Array<{slot:number;expected:ItemStack}>;
}

/** Shared eligibility for player deposits and the dedicated staff reserve. */
export function isOrdinaryDiamond(item:ItemStack):boolean {
  if(!item||item.typeId!=='minecraft:diamond'||(item.nameTag!==undefined&&item.nameTag!==''))return false;
  if(item.getLore()?.length||item.getDynamicPropertyIds()?.length)return false;
  const enchant=item.getComponent('enchantable') as ItemEnchantableComponent|undefined;
  if(enchant&&typeof enchant.getEnchantments==='function'&&enchant.getEnchantments()?.length)return false;
  const durability=item.getComponent('durability') as ItemDurabilityComponent|undefined;
  return !durability||typeof durability.damage!=='number'||durability.damage<=0;
}

export class MinecraftInventory implements InventoryPort<ItemStack> {
  private activeBindings = new Map<string, ActiveBinding[]>();

  private getPlayer(holderId: string): Player {
    if (!holderId || typeof holderId !== 'string') {
      throw new Error('Invalid holderId: account ID must be a non-empty string');
    }
    const matching: Player[] = [];
    for (const p of gameplayPlayers()) {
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
    return isOrdinaryDiamond(item);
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
    this.activeBindings.set(holderId, [{
      slot,
      tick: system.currentTick,
      handle
    }]);
    return handle;
  }

  selectStacks(holderId:string,slots:readonly number[]):ItemStack[] {
    this.activeBindings.delete(holderId);
    if(!Array.isArray(slots)||slots.length<1||slots.length>6||new Set(slots).size!==slots.length)throw Error('Choose one to six distinct inventory slots');
    const container=this.getPlayer(holderId).getComponent('minecraft:inventory')?.container;if(!container)throw Error('Player inventory container unavailable');
    const bindings=slots.map(slot=>{
      if(!Number.isSafeInteger(slot)||slot<0||slot>=container.size)throw Error('Invalid component slot');
      const item=container.getItem(slot);if(!item)throw Error('A component slot is empty');return {slot,tick:system.currentTick,handle:item.clone()};
    });
    this.activeBindings.set(holderId,bindings);return bindings.map(b=>b.handle);
  }

  /** Bind an exact stackable variant across inventory slots for one synchronous
   * listing transaction. Each removal revalidates every remaining native slot. */
  selectStockGroup(holderId:string,slots:readonly number[]):ItemStack {
    this.activeBindings.delete(holderId);
    if(!Array.isArray(slots)||!slots.length||slots.length>36||new Set(slots).size!==slots.length)throw Error('Choose distinct inventory stock slots');
    const container=this.getPlayer(holderId).getComponent('minecraft:inventory')?.container;if(!container)throw Error('Inventory is unavailable');
    const group=slots.map(slot=>{if(!Number.isSafeInteger(slot)||slot<0||slot>=container.size)throw Error('Invalid stock slot');const item=container.getItem(slot);if(!item||!this.isSupportedItem(item).supported)throw Error('Selected stock changed');return {slot,expected:item.clone()};});
    const first=group[0].expected,unit=first.clone();unit.amount=1;const identity=displaySampleIdentity(unit);
    for(const entry of group){const other=entry.expected.clone();other.amount=1;if(displaySampleIdentity(other)!==identity||group.length>1&&!first.isStackableWith(entry.expected))throw Error('Group only truly equivalent native stackable items');}
    const handle=first.clone();handle.amount=1;this.activeBindings.set(holderId,[{slot:slots[0],tick:system.currentTick,handle,group}]);return handle;
  }
  private stockBinding(item:ItemStack):ActiveBinding|undefined {
    for(const bindings of this.activeBindings.values()){const binding=bindings.find(binding=>binding.handle===item&&binding.group);if(binding)return binding;}
    return;
  }
  selectionEvidence(item:ItemStack):{identity:string;slots:Array<{slot:number;count:number}>}|undefined{
    const binding=this.stockBinding(item);if(!binding?.group)return;
    return {identity:this.describeExactItem(item).identity,slots:binding.group.map(entry=>({slot:entry.slot,count:entry.expected.amount}))};
  }
  private verifyStockGroup(holderId:string,binding:ActiveBinding):void{
    if(binding.tick!==system.currentTick)throw Error('Stock selection expired');
    const container=this.getPlayer(holderId).getComponent('minecraft:inventory')?.container;if(!container)throw Error('Inventory unavailable');
    for(const entry of binding.group??[]){const current=container.getItem(entry.slot);if(!current||displaySampleIdentity(current)!==displaySampleIdentity(entry.expected))throw Error('Exact inventory stock changed');}
  }
  private removeStockGroup(holderId:string,binding:ActiveBinding,count:number):{success:boolean;item?:ItemStack;errorReason?:string}{
    this.verifyStockGroup(holderId,binding);
    const group=binding.group!,total=group.reduce((sum,entry)=>sum+entry.expected.amount,0);
    if(!Number.isSafeInteger(count)||count<1||count>binding.handle.maxAmount||count>total)return {success:false,errorReason:'INVALID_STOCK_QUANTITY'};
    const container=this.getPlayer(holderId).getComponent('minecraft:inventory')!.container!,result=binding.handle.clone();result.amount=count;
    let remaining=count;
    // The caller has already persisted a per-copy intent. Any thrown native
    // write fences it; these source snapshots are never blindly replayed.
    for(const entry of group){
      if(!remaining)break;const take=Math.min(entry.expected.amount,remaining),left=entry.expected.amount-take;
      if(left){const next=entry.expected.clone();next.amount=left;container.setItem(entry.slot,next);const actual=container.getItem(entry.slot);if(!actual||displaySampleIdentity(actual)!==displaySampleIdentity(next))throw Error('Stock source write is uncertain');entry.expected=next;}
      else{container.setItem(entry.slot,undefined);if(container.getItem(entry.slot)!==undefined)throw Error('Stock source removal is uncertain');entry.expected=entry.expected.clone();entry.expected.amount=1;}
      remaining-=take;
      if(!left)entry.slot=-1;
    }
    binding.group=group.filter(entry=>entry.slot>=0);
    if(!binding.group.length)this.activeBindings.delete(holderId);
    return {success:true,item:result};
  }

  describeExactItem(item:ItemStack):{identity:string;count:number;nativeMaxStack:number} {
    const unit=item.clone();unit.amount=1;const binding=this.stockBinding(item);return {identity:displaySampleIdentity(unit),count:binding?.group?.reduce((sum,entry)=>sum+entry.expected.amount,0)??item.amount,nativeMaxStack:item.maxAmount};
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
    const potion=item.getComponent('minecraft:potion');
    return {
      ...(potion?{potion:{effectId:potion.potionEffectType.id,deliveryId:potion.potionDeliveryType.id,durationTicks:potion.potionEffectType.durationTicks}}:{}),
      typeId: item.typeId,
      nameTag: item.nameTag,
      amount: item.amount,
      damage: durability ? durability.damage : undefined,
      enchantmentsSummary: enchants,
      lore: item.getLore()
    };
  }

  deliveryTarget(holderId:string):{container:import('@minecraft/server').Container;playerId:string} {
    const player=this.getPlayer(holderId),container=player.getComponent('minecraft:inventory')?.container;
    if(!player.isValid||!container)throw Error('Authenticated recipient inventory is unavailable');return {container,playerId:player.id};
  }

  canReceiveItems(holderId:string,items:readonly ItemStack[]):boolean {
    try{
      const container=this.getPlayer(holderId).getComponent('minecraft:inventory')?.container;if(!container)return false;
      return canFitCheckout(Array.from({length:container.size},(_,slot)=>container.getItem(slot)),items,{amount:item=>item.amount,maximum:item=>item.maxAmount,stackable:(left,right)=>left.isStackableWith(right)});
    }catch{return false;}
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
    const bindings=this.activeBindings.get(holderId)??[];
    for(const binding of bindings)if(binding.tick===system.currentTick&&itemMatcher(binding.handle)){
      if(binding.group){try{this.verifyStockGroup(holderId,binding);return binding.group.reduce((sum,entry)=>sum+entry.expected.amount,0)>=count;}catch{return false;}}
      const actual=inv.container.getItem(binding.slot);
      if(actual&&displaySampleIdentity(actual)===displaySampleIdentity(binding.handle)&&actual.amount>=count)return true;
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
      const bindings=this.activeBindings.get(holderId);
      if(!bindings?.length)return {success:false,errorReason:'NO_ACTIVE_BINDING'};
      if(bindings.some(binding=>binding.tick!==system.currentTick)){this.activeBindings.delete(holderId);return {success:false,errorReason:'SELECTION_EXPIRED'};}
      const matches=bindings.filter(binding=>matcherOrSlot(binding.handle));
      if(matches.length!==1)return {success:false,errorReason:matches.length?'MATCHER_AMBIGUOUS':'MATCHER_MISMATCH'};
      const binding=matches[0];if(binding.group)return this.removeStockGroup(holderId,binding,count);targetSlot=binding.slot;expectedHandle=binding.handle;
      const rest=bindings.filter(b=>b!==binding);if(rest.length)this.activeBindings.set(holderId,rest);else this.activeBindings.delete(holderId);
    }
    if(typeof matcherOrSlot==='number')this.activeBindings.delete(holderId);
    if (targetSlot < 0 || targetSlot >= inv.container.size) {
      return { success: false, errorReason: 'ITEM_NOT_FOUND' };
    }
    const currentStack = inv.container.getItem(targetSlot);
    if (!currentStack) {
      return { success: false, errorReason: 'SLOT_EMPTY' };
    }
    if (expectedHandle) {
      if (displaySampleIdentity(currentStack)!==displaySampleIdentity(expectedHandle)) {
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
