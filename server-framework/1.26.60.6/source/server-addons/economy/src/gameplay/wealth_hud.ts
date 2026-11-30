import { ScriptEventSource, system, world, type Player } from "@minecraft/server";
import type { EconomyPlatform } from "./types.js";
import {applyHudNoticeMessage,hudNoticeActive,parseHudNoticeMessage,retainHudNotices} from '../runtime/hud_notice.js';

/** Other packs reserve the action bar briefly while displaying a notice. */
export const HUD_NOTICE_EVENT = "economy:hud_notice";
const REFRESH_TICKS = 40;

export function installWealthHud(platform: EconomyPlatform): void {
  system.afterEvents.scriptEventReceive.subscribe((event) => {
    if (event.id !== HUD_NOTICE_EVENT || event.sourceType !== ScriptEventSource.Server) return;
    const message = parseHudNoticeMessage(event.message);
    // Invalid notices do not change the display or player balances.
    if (!message || !world.getAllPlayers().some((player) => player.id === message.player)) return;
    applyHudNoticeMessage(message);
  });

  system.runInterval(() => {
    const players = world.getAllPlayers();
    const online = new Set(players.map((player) => player.id));
    retainHudNotices(online);
    for (const player of players) {
      if (hudNoticeActive(player.id)) continue;
      refreshWealthHud(player, platform);
    }
  }, REFRESH_TICKS);
}

export function refreshWealthHud(player: Player, platform: EconomyPlatform): void {
  try {
    if (!player.isValid) return;
    // Read existing identities only: a display refresh must never create/commit an account.
    const accountId = player.getDynamicProperty("bedrock_econ:account_id");
    if (typeof accountId !== "string") {
      player.onScreenDisplay.setActionBar("§6Coins: §f0 §7| §ePending: §f0§r");
      return;
    }
    const balance = platform.engine.getBalance(accountId);
    if (!balance.ok) {
      player.onScreenDisplay.setActionBar("§7Coins: unavailable§r");
      return;
    }
    player.onScreenDisplay.setActionBar(
      `§6Coins: §f${balance.value.coins.toLocaleString()} §7| §ePending: §f${balance.value.pendingCoins.toLocaleString()}§r`
    );
  } catch {
    // A player may disconnect between the player list and the display update.
  }
}
