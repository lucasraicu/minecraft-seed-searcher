/**
 * Central Bank & Player Economy — Wealth Registry & Terminal UI
 * Paginated leaderboard supporting offline accounts, shared ranks on ties,
 * percentage calculation, and cached computation.
 */

import { ActionFormData, type ActionFormResponse } from "@minecraft/server-ui";
import type { Player } from "@minecraft/server";
import type { EconomyPlatform } from "./types.js";
import { totalWealth, compareWealth } from "../core/ledger.js";
import { SessionManager } from "./validation.js";

export interface RankedAccountDisplay {
  readonly rank: number;
  readonly accountId: string;
  readonly displayName: string;
  readonly coins: number;
  readonly diamonds: number;
  readonly percentOfSupply: string;
}

export interface CachedLeaderboard {
  readonly generation: number;
  readonly timestamp: number;
  readonly totalCoins: number;
  readonly totalDiamonds: number;
  readonly activeLotsCount: number;
  readonly entries: RankedAccountDisplay[];
}

let cachedLeaderboard: CachedLeaderboard | undefined;
let cachedLedger: object | undefined;
const CACHE_TTL_MS = 15_000;

/**
 * Computes or retrieves cached ranked accounts with shared ranks for ties.
 */
export function getRankedLeaderboard(platform: EconomyPlatform, refresh = false): CachedLeaderboard {
  const ledger = platform.engine.getLedger();
  const now = Date.now();

  if (
    !refresh && cachedLedger === ledger && cachedLeaderboard &&
    cachedLeaderboard.generation === ledger.generation &&
    now - cachedLeaderboard.timestamp < CACHE_TTL_MS
  ) {
    return cachedLeaderboard;
  }

  // Calculate total circulating coins
  let totalCoins = 0;
  const accountsList = Array.from(ledger.accounts.values());
  for (const acc of accountsList) {
    totalCoins += totalWealth(acc);
  }

  // Sort descending by coins, stable tie-break by accountId ascending
  const sorted = [...accountsList].sort(compareWealth);

  // Count active lots
  let activeLotsCount = 0;
  for (const lot of ledger.lots.values()) {
    if (lot.status === "ACTIVE") activeLotsCount++;
  }

  // Assign shared ranks for ties
  const rankedEntries: RankedAccountDisplay[] = [];
  let currentRank = 1;

  for (let i = 0; i < sorted.length; i++) {
    const acc = sorted[i];
    if (i > 0 && totalWealth(acc) < totalWealth(sorted[i - 1])) {
      currentRank = i + 1; // 1224 competition ranking
    }

    const diamonds = totalWealth(acc) / 10;
    const pct =
      totalCoins > 0 ? ((totalWealth(acc) / totalCoins) * 100).toFixed(1) + "%" : "0.0%";

    rankedEntries.push({
      rank: currentRank,
      accountId: acc.accountId,
      displayName: acc.displayName,
      coins: totalWealth(acc),
      diamonds,
      percentOfSupply: pct,
    });
  }

  cachedLedger = ledger;
  cachedLeaderboard = {
    generation: ledger.generation,
    timestamp: now,
    totalCoins,
    totalDiamonds: totalCoins / 10,
    activeLotsCount,
    entries: rankedEntries,
  };

  return cachedLeaderboard;
}

const MAX_LEADERBOARD_ITERATIONS = 50;

/**
 * Opens the terminal / lectern paginated leaderboard UI.
 */
export async function openTerminalLeaderboard(
  player: Player,
  platform: EconomyPlatform,
  page = 0
): Promise<void> {
  if (!player.isValid) return;

  const sessionPlayerId = player.id;
  if (!SessionManager.acquire(player, "leaderboard")) {
    player.sendMessage("§e[Wealth Registry] You already have an open menu.");
    return;
  }

  try {
    let currentPage = Math.max(0, page);

    for (let iter = 0; iter < MAX_LEADERBOARD_ITERATIONS; iter++) {
      if (!player.isValid) return;

      const data = getRankedLeaderboard(platform, true);
      const myAccountId = platform.account(player);
      const myEntry = data.entries.find((e) => e.accountId === myAccountId);

      const pageSize = 10;
      const totalPages = Math.max(1, Math.ceil(data.entries.length / pageSize));
      currentPage = Math.max(0, Math.min(currentPage, totalPages - 1));

      const pageEntries = data.entries.slice(
        currentPage * pageSize,
        (currentPage + 1) * pageSize
      );

      let personalStatus = "";
      if (myEntry) {
        personalStatus =
          `§7Your Wealth: §eRank #${myEntry.rank} §7— §6${myEntry.coins.toLocaleString()} coins ` +
          `§7(§b${myEntry.diamonds.toLocaleString()} diamonds§7, §a${myEntry.percentOfSupply}§7)\n\n`;
      } else {
        personalStatus = "§7Your Wealth: §8(No registered account)\n\n";
      }

      let bodyText =
        `§eCentral Bank Wealth Registry\n` +
        `§7Ranked by total wealth: available + pending earnings.\n` +
        `§7Circulating Coins: §6${data.totalCoins.toLocaleString()} §7(§b${data.totalDiamonds.toLocaleString()} reserve diamonds§7)\n` +
        `§7Active Market Lots: §f${data.activeLotsCount}\n` +
        `§7Page: §f${currentPage + 1} / ${totalPages}\n\n` +
        personalStatus +
        `§fServer Accounts (select an account for details):`;

      const form = new ActionFormData()
        .title("§6SMP Wealth Registry")
        .body(bodyText);

      for (const e of pageEntries) {
        form.button(
          `#${e.rank} §f${e.displayName}\n§6${e.coins.toLocaleString()} coins §7(§b${e.diamonds} dia§7, §a${e.percentOfSupply}§7)`,
          "textures/items/gold_ingot"
        );
      }

      let buttonIndex = pageEntries.length;
      let prevIndex = -1;
      let nextIndex = -1;

      if (currentPage > 0) {
        prevIndex = buttonIndex++;
        form.button("§b« Previous Page", "textures/ui/left_arrow");
      }
      if (currentPage < totalPages - 1) {
        nextIndex = buttonIndex++;
        form.button("§bNext Page »", "textures/ui/right_arrow");
      }
      const closeIndex = buttonIndex++;
      form.button("§cClose", "textures/ui/cancel");

      const res: ActionFormResponse = await form.show(player);
      if (res.canceled || res.selection === undefined) return;

      if (res.selection === closeIndex) {
        return;
      }

      if (res.selection === prevIndex) {
        currentPage = Math.max(0, currentPage - 1);
        continue;
      }

      if (res.selection === nextIndex) {
        currentPage = Math.min(totalPages - 1, currentPage + 1);
        continue;
      }

      // Account entry selected (res.selection < pageEntries.length)
      const selected = pageEntries[res.selection];
      if (!selected) continue;

      // Re-fetch data to check current state and handle disappearing accounts gracefully
      const freshData = getRankedLeaderboard(platform, true);
      const freshEntry = freshData.entries.find((e) => e.accountId === selected.accountId);

      if (!freshEntry) {
        const notFoundForm = new ActionFormData()
          .title("§6Account Details")
          .body(`§cAccount for "§f${selected.displayName}§c" is no longer available in the registry.`)
          .button("§b« Back to Registry", "textures/ui/left_arrow")
          .button("§cClose", "textures/ui/cancel");

        const nfRes: ActionFormResponse = await notFoundForm.show(player);
        if (nfRes.canceled || nfRes.selection !== 0) return;
        continue;
      }

      // Read-only account detail dialog without internal IDs or operator controls
      const detailBody =
        `§eAccount Wealth Breakdown\n\n` +
        `§7Holder: §f${freshEntry.displayName}\n` +
        `§7Standing: §eRank #${freshEntry.rank} §7of §f${freshData.entries.length}\n` +
        `§7Total wealth: §6${freshEntry.coins.toLocaleString()} coins\n` +
        `§7Diamond Equivalent: §b${freshEntry.diamonds.toLocaleString()} diamonds\n` +
        `§7Economy Share: §a${freshEntry.percentOfSupply}\n\n` +
        `§7Central Reserve Context:\n` +
        `§7Circulating Supply: §6${freshData.totalCoins.toLocaleString()} coins\n` +
        `§7Reserve Diamonds: §b${freshData.totalDiamonds.toLocaleString()} diamonds\n` +
        `§7Active Market Lots: §f${freshData.activeLotsCount}`;

      const detailForm = new ActionFormData()
        .title("§6Account Details")
        .body(detailBody)
        .button("§b« Back to Registry", "textures/ui/left_arrow")
        .button("§cClose", "textures/ui/cancel");

      const detailRes: ActionFormResponse = await detailForm.show(player);
      if (detailRes.canceled || detailRes.selection !== 0) return;
    }
  } finally {
    SessionManager.release(sessionPlayerId);
  }
}
