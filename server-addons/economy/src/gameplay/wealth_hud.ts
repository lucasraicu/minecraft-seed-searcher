import { ScriptEventSource, system, world, type Player } from "@minecraft/server";
import type { EconomyPlatform } from "./types.js";

/** Other packs reserve the action bar briefly while displaying a notice. */
export const HUD_NOTICE_EVENT = "economy:hud_notice";
const REFRESH_TICKS = 40;
const MAX_NOTICE_TICKS = 100;

export function installWealthHud(platform: EconomyPlatform): void {
  const noticeUntil = new Map<string, number>();

  system.afterEvents.scriptEventReceive.subscribe((event) => {
    if (event.id !== HUD_NOTICE_EVENT || event.sourceType !== ScriptEventSource.Server) return;
    if (event.message.length > 512) return;
    try {
      const data = JSON.parse(event.message) as { player?: unknown; ticks?: unknown };
      if (typeof data.player !== "string" || !Number.isInteger(data.ticks) ||
          typeof data.ticks !== "number" || data.ticks < 1 || data.ticks > MAX_NOTICE_TICKS) return;
      if (!world.getAllPlayers().some((player) => player.id === data.player)) return;
      noticeUntil.set(data.player, Math.max(noticeUntil.get(data.player) ?? 0, system.currentTick + data.ticks));
    } catch {
      // Invalid notices do not change the display or player balances.
    }
  });

  system.runInterval(() => {
    const players = world.getAllPlayers();
    const online = new Set(players.map((player) => player.id));
    for (const [id, until] of noticeUntil) {
      if (!online.has(id) || until <= system.currentTick) noticeUntil.delete(id);
    }
    for (const player of players) {
      if (noticeUntil.has(player.id)) continue;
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
