/**
 * Central Bank & Player Economy — Portable Bank Card Interface
 * Provides balance/listing inspection and authenticated, confirmed coin transfers
 * within the configured 2048x2048 Overworld bounds.
 */

import { ActionFormData } from "@minecraft/server-ui";
import type { Player } from "@minecraft/server";
import type { EconomyPlatform, LotRecord } from "./types.js";
import { SessionManager } from "./validation.js";
import { openTerminalLeaderboard } from "./leaderboard_ui.js";
import { handleTransferFlow } from './transfers_ui.js';
import { showCapturedSaleNotice } from './sale_notices.js';

/**
 * Handles use of the portable economy:bank_card item.
 */
export async function openCardUI(
  player: Player,
  platform: EconomyPlatform
): Promise<void> {
  if (!player.isValid) return;

  // Strict geographical range check (2048x2048 Overworld centered on CX/CZ)
  if (!platform.bank.cardAllowed(player)) {
    player.sendMessage(
      "§c[Bank Card] Signal unreachable. Bank Cards function exclusively within the certified 2048x2048 Overworld territory."
    );
    return;
  }

  const sessionPlayerId = player.id;
  if (!SessionManager.acquire(player, "bank_card")) {
    player.sendMessage("§e[Bank Card] You already have an open menu.");
    return;
  }

  let showRankings = false;
  let showTransfer = false;
  try {
    const accountId = platform.account(player);
    showCapturedSaleNotice(player, platform);
    const balRes = platform.engine.getBalance(accountId);
    if (!balRes.ok) { player.sendMessage(`§c[Bank Card] Balance unavailable: ${balRes.error.message}`); return; }
    const coins = balRes.value.coins;
    const developmentServices = platform.engine.getConfig().storageBackend === 'cow';
    const diamonds = Math.floor(coins / (developmentServices ? 11 : 10));

    // Collect active lots owned by this player
    const ledger = platform.engine.getLedger();
    const myLots: LotRecord[] = [];

    for (const lot of ledger.lots.values()) {
      if (lot.sellerAccountId === accountId && lot.status === "ACTIVE") {
        myLots.push(lot);
      }
    }

    let bodyText =
      `§7Account: §e${player.name}§r\n` +
      `§7Available: §6${coins.toLocaleString()} coins§r\n` +
      `§7Pending: §6${balRes.value.pendingCoins.toLocaleString()} coins §7(collect at the bank)\n` +
      `§7Total wealth: §6${balRes.value.totalWealth.toLocaleString()} coins\n` +
      `§7Withdrawable value: §b${diamonds.toLocaleString()} diamonds§r\n\n` +
      `§eActive Market Listings (${myLots.length} / ${platform.engine.getConfig().maxLotsPerStall}):\n`;

    if (myLots.length === 0) {
      bodyText += "§8(No active lots currently listed)\n";
    } else {
      for (const lot of myLots) {
        const itemName = lot.itemPreview.nameTag || lot.itemPreview.typeId;
        bodyText += ` §7• §f${itemName} x${lot.count} §7— §6${lot.priceCoins} coins §8[Stall ${lot.stallId}]\n`;
      }
    }

    bodyText += developmentServices
      ? `\n§8Deposits, withdrawals and earnings collection require a teller.\n§8Transfers require your activated card within the bank territory.`
      : `\n§8Note: Bank Cards are strictly read-only.\n§8Financial transactions and market operations require visiting the Central Bank.`;

    const form = new ActionFormData()
      .title("§6Central Bank Card")
      .body(bodyText)
      .button("§6Wealth Rankings", "textures/items/gold_ingot")
      .button("§cClose", "textures/ui/cancel");
    if (developmentServices) form.button("§bTransfer Coins", "textures/items/gold_nugget");

    const response = await form.show(player);
    showRankings = !response.canceled && response.selection === 0;
    showTransfer = developmentServices && !response.canceled && response.selection === 2;
    if (showTransfer) {
      // Reuse the card's active session; a second input cannot open another transfer.
      await handleTransferFlow(player, platform, 'card');
    }
  } finally {
    SessionManager.release(sessionPlayerId);
  }

  // Hand off only after releasing the card's form session.
  if (showRankings && player.isValid && platform.bank.cardAllowed(player)) {
    await openTerminalLeaderboard(player, platform);
  }
}
