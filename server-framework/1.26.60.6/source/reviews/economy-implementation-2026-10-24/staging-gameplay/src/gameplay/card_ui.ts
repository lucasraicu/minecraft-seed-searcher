/**
 * Central Bank & Player Economy — Portable Bank Card Interface
 * Provides strictly read-only access to balance and active stall listings
 * within the configured 2048x2048 Overworld bounds.
 */

import { ActionFormData } from "@minecraft/server-ui";
import type { Player } from "@minecraft/server";
import type { EconomyPlatform, LotRecord } from "./types.js";
import { SessionManager } from "./validation.js";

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

  if (!SessionManager.acquire(player, "bank_card")) {
    player.sendMessage("§e[Bank Card] You already have an open menu.");
    return;
  }

  try {
    const accountId = platform.account(player);
    const balRes = platform.engine.getBalance(accountId);
    const coins = balRes.ok ? balRes.value.coins : 0;
    const diamonds = Math.floor(coins / 10);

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
      `§7Coin Balance: §6${coins.toLocaleString()} coins§r\n` +
      `§7Diamond Value: §b${diamonds.toLocaleString()} diamonds§r\n\n` +
      `§eActive Market Listings (${myLots.length} / 10):\n`;

    if (myLots.length === 0) {
      bodyText += "§8(No active lots currently listed)\n";
    } else {
      for (const lot of myLots) {
        const itemName = lot.itemPreview.nameTag || lot.itemPreview.typeId;
        bodyText += ` §7• §f${itemName} x${lot.count} §7— §6${lot.priceCoins} coins §8[Stall ${lot.stallId}]\n`;
      }
    }

    bodyText +=
      `\n§8Note: Bank Cards are strictly read-only.\n` +
      `§8Financial transactions and market operations require visiting the Central Bank.`;

    const form = new ActionFormData()
      .title("§6Central Bank Card")
      .body(bodyText)
      .button("§cClose", "textures/ui/cancel");

    await form.show(player);
  } finally {
    SessionManager.release(player);
  }
}
