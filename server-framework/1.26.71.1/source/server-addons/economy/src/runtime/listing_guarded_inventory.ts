import type {ItemStack} from '@minecraft/server';
import type {ItemSupportCheck} from '../core/ports.js';
import {listingBlockReason} from '../core/listing_policy.js';
import {MinecraftInventory} from './inventory.js';

/**
 * The production inventory adapter, plus the rule that grave items, the advancements
 * book and Economy's own items can never be listed. Every listing path — the engine's
 * listLot check, stock selection, pack and restock custody, and the menus that filter
 * on isSupportedItem — goes through this method.
 *
 * Kept outside inventory.ts on purpose: that file is bound by hash to the native
 * auction qualification evidence, so changing it would invalidate that evidence.
 */
export class ListingGuardedInventory extends MinecraftInventory {
  override isSupportedItem(item: ItemStack): ItemSupportCheck {
    const blocked = item ? listingBlockReason(item.typeId) : undefined;
    return blocked ? {supported: false, reason: blocked} : super.isSupportedItem(item);
  }
}
