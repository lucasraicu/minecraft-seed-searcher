import { isMapSurveyor } from '../runtime/map_surveyor_identity.js';
import { EquipmentSlot, ItemLockMode, ItemStack, system, world, type Player } from "@minecraft/server";
import type { EconomyPlatform } from './types.js';
import { BANK_CARD_OWNER_PROPERTY } from './bank_access.js';
import { appendAuditRecord, isOperator } from './admin_recovery_tools.js';

const ACCESS_ITEMS: readonly string[] = Object.freeze(["economy:bank_card", "ba:advancements_book", "effect99:key", "economy:rules_guide"]);
const PORTABLE_ITEMS = new Set([...ACCESS_ITEMS, "economy:bounty_compass"]);
const refusedIssuances = new WeakMap<Player, Set<string>>();
const issuanceKey = (typeId: string) => 'economy:portable_issued_' + typeId.replace(':', '_');

function hasIssuance(player: Player, typeId: string): boolean {
  const record = player.getDynamicProperty(issuanceKey(typeId));
  if (record === undefined) return false;
  if (record !== true) throw Error('Invalid portable item issuance record');
  return true;
}

function recordIssuance(player: Player, typeId: string): void {
  player.setDynamicProperty(issuanceKey(typeId), true);
  if (!hasIssuance(player, typeId)) throw Error('Portable item issuance record failed readback');
}

function verifiedProtection(item: ItemStack | undefined, typeId: string): boolean {
  return item?.typeId === typeId && item.amount === 1 && item.lockMode === ItemLockMode.inventory && item.keepOnDeath;
}

function refuseDuplicate(player: Player, typeId: string): void {
  let refused = refusedIssuances.get(player);
  if (!refused) refusedIssuances.set(player, refused = new Set());
  if (refused.has(typeId)) return;
  refused.add(typeId);
  console.warn(`[PORTABLE_ITEMS] ${JSON.stringify({ player: player.name, refused: typeId, reason: 'ALREADY_ISSUED' })}`);
}

/** Clear one online player's item record after operator verification. Existing items still count. */
export function clearPortableIssuance(operator: Player, target: Player, typeId: string): boolean {
  if (!isOperator(operator) || !target.isValid || !ACCESS_ITEMS.includes(typeId)) throw Error('Operator and one protected item are required');
  if (!hasIssuance(target, typeId)) return false;
  const audit = { timestamp: Date.now(), operatorId: operator.id, operatorName: operator.name,
    action: 'PORTABLE_ITEM_REISSUE' as const, targetId: target.id, reason: typeId };
  if (!appendAuditRecord({ ...audit, status: 'ATTEMPTED' })) throw Error('Reissue audit is unavailable');
  try {
    target.setDynamicProperty(issuanceKey(typeId), undefined);
    if (hasIssuance(target, typeId)) throw Error('Reissue record was not cleared');
  } catch (error) {
    appendAuditRecord({ ...audit, status: 'FAILED', error: String(error) });
    throw error;
  }
  appendAuditRecord({ ...audit, status: 'COMMITTED' });
  console.warn(`[PORTABLE_ITEMS] ${JSON.stringify({ operator: operator.name, player: target.name, reissue: typeId })}`);
  return true;
}

export function isProtectedAccessItem(item: { typeId: string } | undefined): boolean {
  return !!item && ACCESS_ITEMS.includes(item.typeId);
}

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

type IssuanceResult = "PRESENT" | "REFUSED" | "FULL" | "ISSUED";

interface ScanOptions {
  protect: boolean;
  issueMissing: boolean;
  bindAccountId?: string;
  onlyItem?: string;
}

function bindCardItem(item: ItemStack, accountId: string): boolean {
  try {
    if (
      item.typeId !== "economy:bank_card" ||
      typeof item.getDynamicProperty !== "function" ||
      typeof item.setDynamicProperty !== "function" ||
      item.getDynamicProperty(BANK_CARD_OWNER_PROPERTY) !== undefined
    ) {
      return false;
    }
    item.setDynamicProperty(BANK_CARD_OWNER_PROPERTY, accountId);
    return true;
  } catch {
    return false;
  }
}

function scanPortableInventory(player: Player, options: ScanOptions): IssuanceResult | undefined {
  try {
    if (!player.isValid || isMapSurveyor(player)) return;
    const inventory = player.getComponent("minecraft:inventory")?.container;
    if (!inventory && options.issueMissing && !options.protect) return;

    const present = options.issueMissing ? new Set<string>() : undefined;
    const confirmed = options.issueMissing ? new Set<string>() : undefined;
    const emptySlots: number[] | undefined = options.issueMissing ? [] : undefined;

    if (inventory) {
      // Capacity cannot change during this synchronous scan: read it once instead of once per slot.
      for (let slot = 0, size = inventory.size; slot < size; slot++) {
        const item = inventory.getItem(slot);
        if (!item) {
          emptySlots?.push(slot);
          continue;
        }
        if (isPortableItem(item)) present?.add(item.typeId);
        let dirty = false;
        if (options.protect && protectPortableItem(item)) dirty = true;
        if (options.bindAccountId && bindCardItem(item, options.bindAccountId)) dirty = true;
        if (dirty) inventory.setItem(slot, item);
        if (confirmed && ACCESS_ITEMS.includes(item.typeId) &&
          verifiedProtection(dirty ? inventory.getItem(slot) : item, item.typeId)) confirmed.add(item.typeId);
      }
    }

    const equipment = player.getComponent("minecraft:equippable");
    const offhand = equipment?.getEquipment(EquipmentSlot.Offhand);
    if (offhand) {
      if (isPortableItem(offhand)) present?.add(offhand.typeId);
      let dirty = false;
      if (options.protect && protectPortableItem(offhand)) dirty = true;
      if (options.bindAccountId && bindCardItem(offhand, options.bindAccountId)) dirty = true;
      if (dirty && equipment) equipment.setEquipment(EquipmentSlot.Offhand, offhand);
      if (confirmed && ACCESS_ITEMS.includes(offhand.typeId) &&
        verifiedProtection(dirty ? equipment?.getEquipment(EquipmentSlot.Offhand) : offhand, offhand.typeId)) confirmed.add(offhand.typeId);
    }

    if (!options.issueMissing || !inventory || !present || !confirmed || !emptySlots) return;
    const cursor = player.getComponent('minecraft:cursor_inventory')?.item;
    if (cursor && isPortableItem(cursor)) present.add(cursor.typeId);
    for (const typeId of options.onlyItem ? [options.onlyItem] : ACCESS_ITEMS) {
      // One unavailable item or unwritable record must not block the other packs.
      try {
        const issued = hasIssuance(player, typeId);
        if (present.has(typeId)) {
          refusedIssuances.get(player)?.delete(typeId);
          // A verified item may have reached its slot immediately before a crash.
          if (!issued && confirmed.has(typeId)) recordIssuance(player, typeId);
          if (options.onlyItem) return "PRESENT";
          continue;
        }
        if (issued) {
          refuseDuplicate(player, typeId);
          if (options.onlyItem) return "REFUSED";
          continue;
        }
        const slot = emptySlots[0];
        if (slot === undefined) {
          if (options.onlyItem) return "FULL";
          continue;
        }
        const item = new ItemStack(typeId, 1);
        protectPortableItem(item);
        if (options.bindAccountId) bindCardItem(item, options.bindAccountId);
        // Reserve this slot for this pass even if the native write/readback throws.
        emptySlots.shift();
        inventory.setItem(slot, item);
        if (verifiedProtection(inventory.getItem(slot), typeId)) {
          recordIssuance(player, typeId);
          console.warn(`[PORTABLE_ITEMS] ${JSON.stringify({ player: player.name, issued: typeId, protected: true, keepOnDeath: true })}`);
          if (options.onlyItem) return "ISSUED";
        }
      } catch {
        // An unavailable item or interrupted readback is retried from inventory.
      }
    }
  } catch {
    // Disconnected or inaccessible inventories are retried on the next update.
  }
}

export function protectPlayerPortableItems(player: Player): void {
  scanPortableInventory(player, { protect: true, issueMissing: false });
}

/** Issue missing access items in empty slots only; never drop or replace stock. */
export function ensurePlayerPortableItems(player: Player): void {
  scanPortableInventory(player, { protect: false, issueMissing: true });
}

/** Teller activation and retry use the same cursor check and durable issue-once record. */
export function deliverProtectedServerCard(player: Player, accountId?: string): IssuanceResult | undefined {
  return scanPortableInventory(player, { protect: true, issueMissing: true,
    bindAccountId: accountId, onlyItem: "economy:bank_card" });
}

function resolveBindAccountId(player: Player, platform?: EconomyPlatform): string | undefined {
  if (platform?.engine.getConfig?.()?.storageBackend !== 'cow') return undefined;
  try {
    const accountId = platform.account(player);
    return platform.engine.getAccount(accountId)?.bankCardActivated ? accountId : undefined;
  } catch {
    /* Inventory/session not ready; next refresh retries without granting access. */
    return undefined;
  }
}

function refreshPortableItems(player: Player, platform?: EconomyPlatform, activeRefreshIds?: Set<string>): void {
  if (!player.isValid || isMapSurveyor(player)) return;
  const playerId = typeof player.id === 'string' && player.id ? player.id : undefined;
  if (playerId) activeRefreshIds?.add(playerId);
  try {
    const bindAccountId = resolveBindAccountId(player, platform);
    scanPortableInventory(player, { protect: true, issueMissing: true, bindAccountId });
  } finally {
    if (playerId) activeRefreshIds?.delete(playerId);
  }
}

/** Coalesces queued spawn/inventory refreshes per player without retaining offline players. */
export function installPortableItemProtection(platform?: EconomyPlatform): () => void {
  const pendingPlayers = new Map<string, Player>();
  const activeRefreshIds = new Set<string>();
  const refreshLimit = 32;
  let fallbackIndex = 0;
  let flushScheduled = false;
  let disposed = false;

  const flushPending = () => {
    flushScheduled = false;
    if (disposed || !pendingPlayers.size) return;
    let refreshed = 0;
    for (const [id, player] of pendingPlayers) {
      if (disposed || refreshed >= refreshLimit) break;
      pendingPlayers.delete(id);
      refreshPortableItems(player, platform, activeRefreshIds);
      refreshed++;
    }
    if (pendingPlayers.size) scheduleFlush();
  };

  const scheduleFlush = () => {
    if (disposed || flushScheduled) return;
    flushScheduled = true;
    try {
      system.run(flushPending);
    } catch {
      flushScheduled = false;
    }
  };

  const queueRefresh = (player: Player | undefined) => {
    if (disposed || !player || !player.isValid || isMapSurveyor(player)) return;
    if (typeof player.id !== 'string' || !player.id) {
      refreshPortableItems(player, platform, activeRefreshIds);
      return;
    }
    if (activeRefreshIds.has(player.id)) return;
    pendingPlayers.set(player.id, player);
    scheduleFlush();
  };

  const onSpawn = world.afterEvents.playerSpawn.subscribe(({ player }) => queueRefresh(player));
  const onInventoryChange = world.afterEvents.playerInventoryItemChange.subscribe(({ player }) => queueRefresh(player));
  const leaveSignal = (world.afterEvents as unknown as {
    playerLeave?: { subscribe(fn: (e: { playerId: string }) => void): unknown; unsubscribe?(fn: unknown): void };
  }).playerLeave;
  const onLeave = leaveSignal?.subscribe?.(({ playerId }) => {
    pendingPlayers.delete(playerId);
  });

  // Rotate over online inventories to cover offhand changes and failed event scheduling.
  const intervalId = system.runInterval(() => {
    if (disposed) return;
    const players = world.getAllPlayers();
    if (!players.length) return;
    for (let i = 0; i < Math.min(refreshLimit, players.length); i++) {
      const player = players[fallbackIndex++ % players.length];
      pendingPlayers.delete(player.id);
      refreshPortableItems(player, platform, activeRefreshIds);
    }
    fallbackIndex %= players.length;
  }, 20);
  for (const player of world.getAllPlayers()) queueRefresh(player);

  return () => {
    disposed = true;
    pendingPlayers.clear();
    activeRefreshIds.clear();
    world.afterEvents.playerSpawn.unsubscribe(onSpawn);
    world.afterEvents.playerInventoryItemChange.unsubscribe(onInventoryChange);
    if (onLeave !== undefined) leaveSignal?.unsubscribe?.(onLeave);
    system.clearRun?.(intervalId);
  };
}
