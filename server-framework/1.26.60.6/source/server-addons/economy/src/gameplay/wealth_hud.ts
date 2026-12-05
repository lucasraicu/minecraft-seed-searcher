import { ScriptEventSource, system, world, type Player } from '@minecraft/server';
import { CombatServices } from '../core/combat_services.js';
import { gameplayPlayers, isMapSurveyor } from '../runtime/map_surveyor_identity.js';
import { applyHudNoticeMessage, hudNoticeActive, parseHudNoticeMessage, retainHudNotices } from '../runtime/hud_notice.js';
import { isProtectedAccessItem } from './portable_items.js';
import type { EconomyPlatform } from './types.js';
import { tone } from './ui/menu.js';

/** Other packs reserve the action bar briefly while displaying a notice. */
export const HUD_NOTICE_EVENT = 'economy:hud_notice';
const REFRESH_TICKS = 40;
const PROTECTED_ITEM_HIDE_TICKS = 60;

export function installWealthHud(platform: EconomyPlatform): void {
  const visible = new Set<string>();
  const hidden = new Map<string, object>();
  const refresh = (player: Player) => {
    if (hudNoticeActive(player.id)) {
      visible.delete(player.id);
    } else if (!hidden.has(player.id) && refreshWealthHud(player, platform)) {
      visible.add(player.id);
    }
  };

  system.afterEvents.scriptEventReceive.subscribe((event) => {
    if (event.id !== HUD_NOTICE_EVENT || event.sourceType !== ScriptEventSource.Server) return;
    const message = parseHudNoticeMessage(event.message);
    // Invalid notices do not change the display or player balances.
    if (!message || !gameplayPlayers().some((player) => player.id === message.player)) return;
    applyHudNoticeMessage(message);
    if (hudNoticeActive(message.player)) visible.delete(message.player);
  });

  world.afterEvents.playerHotbarSelectedSlotChange?.subscribe(({player, itemStack, previousSlotSelected, newSlotSelected}) => {
    if (!player.isValid || isMapSurveyor(player) || previousSlotSelected === newSlotSelected || !isProtectedAccessItem(itemStack)) return;
    const playerId = player.id;
    const selection = {};
    hidden.set(playerId, selection);
    if (visible.delete(playerId) && !hudNoticeActive(playerId)) {
      try { player.onScreenDisplay.setActionBar(''); } catch { /* The player may have left. */ }
    }
    system.runTimeout(() => {
      if (hidden.get(playerId) !== selection) return;
      hidden.delete(playerId);
      if (player.isValid) refresh(player);
    }, PROTECTED_ITEM_HIDE_TICKS);
  });

  system.runInterval(() => {
    const players = gameplayPlayers();
    const online = new Set(players.map((player) => player.id));
    retainHudNotices(online);
    for (const playerId of visible) if (!online.has(playerId)) visible.delete(playerId);
    for (const playerId of hidden.keys()) if (!online.has(playerId)) hidden.delete(playerId);
    for (const player of players) refresh(player);
  }, REFRESH_TICKS);
}

export function refreshWealthHud(player: Player, platform: EconomyPlatform): boolean {
  try {
    if (!player.isValid) return false;
    // Read existing identities only: a display refresh must never create/commit an account.
    const accountId = player.getDynamicProperty('bedrock_econ:account_id');
    const balance = typeof accountId === 'string' ? platform.engine.getBalance(accountId) : undefined;
    if (balance && !balance.ok) {
      player.onScreenDisplay.setActionBar(tone('muted', 'Coins: unavailable'));
      return true;
    }
    const coins = balance?.value.coins ?? 0;
    const pending = balance?.value.pendingCoins ?? 0;
    const gateway = platform.services?.gateway;
    const streak = gateway && typeof accountId === 'string' ? new CombatServices(gateway).profile(accountId).streak.currentStreak : 0;
    const sections = [
      `${tone('warning', 'Coins:')} ${tone('text', coins.toLocaleString())}`,
      `${tone('value', 'Pending:')} ${tone('text', pending.toLocaleString())}`,
      `${tone('value', 'Streak:')} ${tone('text', String(streak))}`,
    ];
    player.onScreenDisplay.setActionBar(sections.join(` ${tone('muted', '|')} `));
    return true;
  } catch {
    // A player may disconnect between the player list and the display update.
    return false;
  }
}
