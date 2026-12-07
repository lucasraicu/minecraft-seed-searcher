import { ScriptEventSource, system, world, type Player } from '@minecraft/server';
import { CombatServices } from '../core/combat_services.js';
import { gameplayPlayers, isMapSurveyor } from '../runtime/map_surveyor_identity.js';
import { applyHudNoticeMessage, hudNoticeActive, parseHudNoticeMessage, releasePlayerHud, retainHudNotices } from '../runtime/hud_notice.js';
import type { EconomyPlatform } from './types.js';
import { tone } from './ui/menu.js';

/** Other packs reserve the action bar briefly while displaying a notice. */
export const HUD_NOTICE_EVENT = 'economy:hud_notice';
/** Direction rows sent by other packs (the Gravestones pack) for the stacked HUD. */
export const HUD_DIRECTION_EVENT = 'economy:hud_direction';
/** Announced every HUD_STACK_READY_TICKS so other packs route directions here instead of writing the bar. */
export const HUD_STACK_READY_EVENT = 'economy:hud_stack_ready';
export const HUD_STACK_READY_TICKS = 100;
const REFRESH_TICKS = 40;
const WEALTH_HUD_VISIBLE_PROPERTY = 'economy:show_wealth_hud';
const GRAVE_KEY = 'effect99:key';
const ITEM_LABEL_TICKS = 40;
const protectedItemNames: Readonly<Record<string,string>> = {
  'economy:bank_card': 'Server Card',
  'ba:advancements_book': 'Book of Advancements',
  [GRAVE_KEY]: 'Grave Key',
  'economy:rules_guide': 'Rules Guide',
};
const MAX_DIRECTION_TICKS = 100;
const MAX_DIRECTION_LENGTH = 160;

/**
 * Stacked HUD (device findings, December 5). One shared action-bar writer shows, top to bottom:
 *   1. Coins | Pending | Kill Streak
 *   2. directions: grave directions while the Grave Key is selected, otherwise bounty tracking
 * A temporary name row goes above the balance, or below the directions for the Grave Key.
 * The resource pack hides the native popup for those four names.
 * Event and critical notices still take the whole action bar.
 */
// Invisible formatting prefixes select the bottom anchor in Economy's resource pack.
export const WEALTH_HUD_ANCHOR = '§b§e§r';
export const BOUNTY_HUD_ANCHOR = '§b§6§r';
export const GRAVE_HUD_ANCHOR = '§b§d§r';

export type HudDirectionSource = 'grave' | 'bounty';
const DIRECTION_RANK: Readonly<Record<HudDirectionSource, number>> = { grave: 2, bounty: 1 };
interface Direction { text: string; until: number }
const directions = new Map<string, Map<HudDirectionSource, Direction>>();
const itemLabels = new Map<string, {typeId: string; until: number}>();
const wealthVisibility = new Map<string, boolean>();
const displayedStacks = new Set<string>();
let renderNow: ((playerId: string) => void) | undefined;

function validText(text: unknown): text is string {
  return typeof text === 'string' && text.length > 0 && text.length <= MAX_DIRECTION_LENGTH && text.split('\n').length <= 2;
}

/** Set (or refresh) a direction row for `ticks`; the stacked HUD redraws at once. */
export function setHudDirection(playerId: string, source: HudDirectionSource, text: string, ticks: number): boolean {
  if (!validText(text) || !Number.isInteger(ticks) || ticks < 1 || ticks > MAX_DIRECTION_TICKS) return false;
  let rows = directions.get(playerId);
  if (!rows) directions.set(playerId, rows = new Map());
  rows.set(source, { text, until: system.currentTick + ticks });
  // A lower-ranked row (bounty under an active Grave Key) waits without redrawing.
  if (activeHudDirectionSource(playerId) === source) renderNow?.(playerId);
  return true;
}

/** Remove a direction row; the stacked HUD redraws at once if it had one. */
export function clearHudDirection(playerId: string, source: HudDirectionSource): boolean {
  const rows = directions.get(playerId);
  if (!rows?.delete(source)) return false;
  if (!rows.size) directions.delete(playerId);
  renderNow?.(playerId);
  return true;
}

function activeHudDirectionSource(playerId: string): HudDirectionSource | undefined {
  const rows = directions.get(playerId);
  if (!rows) return undefined;
  let best: HudDirectionSource | undefined;
  for (const [source, row] of rows) {
    if (row.until <= system.currentTick) { rows.delete(source); continue; }
    if (!best || DIRECTION_RANK[source] > DIRECTION_RANK[best]) best = source;
  }
  if (!rows.size) directions.delete(playerId);
  return best;
}

/** The direction row to show now: the Grave Key's directions take priority over bounty tracking. */
export function activeHudDirection(playerId: string): string | undefined {
  const source = activeHudDirectionSource(playerId);
  return source && directions.get(playerId)?.get(source)?.text;
}

export function resetHudDirectionsForTests(): void {
  directions.clear();
  itemLabels.clear();
  wealthVisibility.clear();
  displayedStacks.clear();
  renderNow = undefined;
}

export function isWealthHudVisible(player: Player): boolean {
  const saved = wealthVisibility.get(player.id);
  if (saved !== undefined) return saved;
  const visible = player.getDynamicProperty(WEALTH_HUD_VISIBLE_PROPERTY) !== false;
  wealthVisibility.set(player.id, visible);
  return visible;
}

export function setWealthHudVisible(player: Player, platform: EconomyPlatform, visible: boolean): void {
  player.setDynamicProperty(WEALTH_HUD_VISIBLE_PROPERTY, visible);
  wealthVisibility.set(player.id, visible);
  refreshWealthHud(player, platform);
}

export type HudDirectionMessage =
  | { kind: 'set'; player: string; source: 'grave'; text: string; ticks: number }
  | { kind: 'clear'; player: string; source: 'grave' };

/** Parse an `economy:hud_direction` payload. Only the Gravestones pack sends one. */
export function parseHudDirectionMessage(message: string): HudDirectionMessage | undefined {
  if (typeof message !== 'string' || message.length > 512) return undefined;
  let data: any;
  try { data = JSON.parse(message); } catch { return undefined; }
  if (!data || typeof data !== 'object' || typeof data.player !== 'string' || !data.player || data.source !== 'grave') return undefined;
  if (data.clear === true) return { kind: 'clear', player: data.player, source: 'grave' };
  if (!validText(data.text) || !Number.isInteger(data.ticks) || data.ticks < 1 || data.ticks > MAX_DIRECTION_TICKS) return undefined;
  return { kind: 'set', player: data.player, source: 'grave', text: data.text, ticks: data.ticks };
}

function selectedItemType(player: Player): string | undefined {
  try {
    return player.getComponent('inventory')?.container?.getItem(player.selectedSlotIndex)?.typeId;
  } catch { return undefined; }
}

export function installWealthHud(platform: EconomyPlatform): void {
  const online = new Map<string, Player>();
  const refresh = (player: Player) => refreshWealthHud(player, platform);
  renderNow = (playerId) => {
    const player = online.get(playerId);
    if (player?.isValid) refresh(player);
  };

  system.afterEvents.scriptEventReceive.subscribe((event) => {
    if (event.sourceType !== ScriptEventSource.Server || event.sourceEntity || event.sourceBlock) return;
    if (event.id === HUD_NOTICE_EVENT) {
      const message = parseHudNoticeMessage(event.message);
      // Invalid notices do not change the display or player balances.
      if (!message || !online.has(message.player)) return;
      applyHudNoticeMessage(message);
      // A released lease hands the bar back to the stack straight away.
      if (message.kind === 'release') renderNow?.(message.player);
    } else if (event.id === HUD_DIRECTION_EVENT) {
      const message = parseHudDirectionMessage(event.message);
      if (!message) return;
      const player = online.get(message.player);
      if (!player?.isValid) return;
      // Script events can arrive after a newer selection. Trust the live slot.
      if (selectedItemType(player) !== GRAVE_KEY) clearHudDirection(message.player, message.source);
      else if (message.kind === 'set') setHudDirection(message.player, message.source, message.text, message.ticks);
    }
  });

  const updateItemLabel = (player: Player) => {
    if (!player.isValid || isMapSurveyor(player)) return;
    const id = player.id;
    const typeId = selectedItemType(player);
    const prior = itemLabels.get(id);
    if (typeId && Object.hasOwn(protectedItemNames, typeId)) {
      const label = {typeId, until: system.currentTick + ITEM_LABEL_TICKS};
      itemLabels.set(id, label);
      system.runTimeout(() => {
        if (itemLabels.get(id) !== label) return;
        itemLabels.delete(id);
        renderNow?.(id);
      }, ITEM_LABEL_TICKS);
    } else {
      itemLabels.delete(id);
    }
    const graveCleared = typeId !== GRAVE_KEY && clearHudDirection(id, 'grave');
    if (!graveCleared && (prior || itemLabels.has(id))) renderNow?.(id);
  };
  world.afterEvents.playerHotbarSelectedSlotChange?.subscribe(({player}) => updateItemLabel(player));
  world.afterEvents.playerInventoryItemChange?.subscribe(({player, inventoryType, slot, beforeItemStack, itemStack}) => {
    if (inventoryType === 'Hotbar' && slot === player.selectedSlotIndex && beforeItemStack?.typeId !== itemStack?.typeId) {
      updateItemLabel(player);
    }
  });
  world.afterEvents.playerSpawn?.subscribe(({player}) => {
    if (!player.isValid || isMapSurveyor(player)) return;
    online.set(player.id, player);
    itemLabels.delete(player.id);
    if (selectedItemType(player) !== GRAVE_KEY) directions.get(player.id)?.delete('grave');
    refresh(player);
  });
  world.afterEvents.playerLeave?.subscribe(({playerId}) => {
    online.delete(playerId);
    directions.delete(playerId);
    itemLabels.delete(playerId);
    wealthVisibility.delete(playerId);
    displayedStacks.delete(playerId);
    releasePlayerHud(playerId);
  });

  system.runInterval(() => {
    const players = gameplayPlayers();
    online.clear();
    for (const player of players) online.set(player.id, player);
    retainHudNotices(new Set(online.keys()));
    for (const playerId of directions.keys()) if (!online.has(playerId)) directions.delete(playerId);
    for (const playerId of itemLabels.keys()) if (!online.has(playerId)) itemLabels.delete(playerId);
    for (const playerId of wealthVisibility.keys()) if (!online.has(playerId)) wealthVisibility.delete(playerId);
    for (const playerId of displayedStacks) if (!online.has(playerId)) displayedStacks.delete(playerId);
    for (const player of players) refresh(player);
  }, REFRESH_TICKS);

  system.runInterval(() => {
    try { if (typeof system.sendScriptEvent === 'function') system.sendScriptEvent(HUD_STACK_READY_EVENT, '1'); } catch { /* Other packs fall back to writing the bar themselves. */ }
  }, HUD_STACK_READY_TICKS);
}

/** Coins | Pending | Kill Streak, read from existing identities only. */
export function wealthHudRow(player: Player, platform: EconomyPlatform): string {
  // Read existing identities only: a display refresh must never create/commit an account.
  const accountId = player.getDynamicProperty('bedrock_econ:account_id');
  const balance = typeof accountId === 'string' ? platform.engine.getBalance(accountId) : undefined;
  if (balance && !balance.ok) return tone('muted', 'Coins: unavailable');
  const coins = balance?.value.coins ?? 0;
  const pending = balance?.value.pendingCoins ?? 0;
  const gateway = platform.services?.gateway;
  const streak = gateway && typeof accountId === 'string' ? new CombatServices(gateway).profile(accountId).streak.currentStreak : 0;
  return [
    `${tone('warning', 'Coins:')} ${tone('text', coins.toLocaleString())}`,
    `${tone('value', 'Pending:')} ${tone('text', pending.toLocaleString())}`,
    `${tone('value', 'Kill Streak:')} ${tone('text', String(streak))}`,
  ].join(` ${tone('muted', '|')} `);
}

export function refreshWealthHud(player: Player, platform: EconomyPlatform): boolean {
  try {
    if (!player.isValid) return false;
    if (hudNoticeActive(player.id)) {
      displayedStacks.delete(player.id);
      return false;
    }
    if (directions.get(player.id)?.has('grave') && selectedItemType(player) !== GRAVE_KEY) {
      directions.get(player.id)?.delete('grave');
    }
    const source = activeHudDirectionSource(player.id);
    const direction = source && directions.get(player.id)?.get(source)?.text;
    const label = itemLabels.get(player.id);
    const item = label && label.until > system.currentTick && selectedItemType(player) === label.typeId
      ? `§7${protectedItemNames[label.typeId]}`
      : undefined;
    const rows: string[] = [];
    if (isWealthHudVisible(player)) rows.push(wealthHudRow(player, platform));
    if (direction) rows.push(direction);
    if (item && label?.typeId === GRAVE_KEY) rows.push(item);
    else if (item) rows.unshift(item);
    if (rows.length === 0) {
      if (!displayedStacks.has(player.id)) return false;
      player.onScreenDisplay.setActionBar('');
      displayedStacks.delete(player.id);
      return true;
    }
    const graveLayout = source === 'grave' || (item && label?.typeId === GRAVE_KEY);
    const prefix = graveLayout ? GRAVE_HUD_ANCHOR : source === 'bounty' ? BOUNTY_HUD_ANCHOR : WEALTH_HUD_ANCHOR;
    player.onScreenDisplay.setActionBar(prefix + rows.join('\n§r'));
    displayedStacks.add(player.id);
    return true;
  } catch {
    // A player may disconnect between the player list and the display update.
    return false;
  }
}
