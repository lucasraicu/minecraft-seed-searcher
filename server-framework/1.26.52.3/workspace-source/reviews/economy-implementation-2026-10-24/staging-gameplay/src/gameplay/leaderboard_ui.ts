/**
 * Central Bank & Player Economy — Wealth Registry & Terminal UI
 * Paginated leaderboard supporting offline accounts, shared ranks on ties,
 * percentage calculation, and cached computation.
 */

import { ActionFormData, type ActionFormResponse } from "@minecraft/server-ui";
import type { Player } from "@minecraft/server";
import type { EconomyPlatform } from "./types.js";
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
const CACHE_TTL_MS = 15_000;

/**
 * Computes or retrieves cached ranked accounts with shared ranks for ties.
 */
export function getRankedLeaderboard(platform: EconomyPlatform): CachedLeaderboard {
  const ledger = platform.engine.getLedger();
  const now = Date.now();

  if (
    cachedLeaderboard &&
    cachedLeaderboard.generation === ledger.generation &&
    now - cachedLeaderboard.timestamp < CACHE_TTL_MS
  ) {
    return cachedLeaderboard;
  }

  // Calculate total circulating coins
  let totalCoins = 0;
  const accountsList = Array.from(ledger.accounts.values());
  for (const acc of accountsList) {
    totalCoins += acc.coins;
  }

  // Sort descending by coins, stable tie-break by accountId ascending
  const sorted = [...accountsList].sort((a, b) => {
    if (b.coins !== a.coins) return b.coins - a.coins;
    return a.accountId.localeCompare(b.accountId);
  });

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
    if (i > 0 && acc.coins < sorted[i - 1].coins) {
      currentRank = i + 1; // 1224 competition ranking
    }

    const diamonds = Math.floor(acc.coins / 10);
    const pct =
      totalCoins > 0 ? ((acc.coins / totalCoins) * 100).toFixed(1) + "%" : "0.0%";

    rankedEntries.push({
      rank: currentRank,
      accountId: acc.accountId,
      displayName: acc.displayName,
      coins: acc.coins,
      diamonds,
      percentOfSupply: pct,
    });
  }

  cachedLeaderboard = {
    generation: ledger.generation,
    timestamp: now,
    totalCoins,
    totalDiamonds: Math.floor(totalCoins / 10),
    activeLotsCount,
    entries: rankedEntries,
  };

  return cachedLeaderboard;
}

/**
 * Opens the terminal / lectern paginated leaderboard UI.
 */
export async function openTerminalLeaderboard(
  player: Player,
  platform: EconomyPlatform,
  page = 0
): Promise<void> {
  if (!player.isValid) return;

  if (!SessionManager.acquire(player, "leaderboard")) {
    player.sendMessage("§e[Wealth Registry] You already have an open menu.");
    return;
  }

  try {
    const data = getRankedLeaderboard(platform);
    const myAccountId = platform.account(player);
    const myEntry = data.entries.find((e) => e.accountId === myAccountId);

    const pageSize = 10;
    const totalPages = Math.max(1, Math.ceil(data.entries.length / pageSize));
    const currentPage = Math.max(0, Math.min(page, totalPages - 1));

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
      `§7Circulating Coins: §6${data.totalCoins.toLocaleString()} §7(§b${data.totalDiamonds.toLocaleString()} reserve diamonds§7)\n` +
      `§7Active Market Lots: §f${data.activeLotsCount}\n` +
      `§7Page: §f${currentPage + 1} / ${totalPages}\n\n` +
      personalStatus +
      `§fServer Accounts:`;

    const form = new ActionFormData()
      .title("§6SMP Wealth Registry")
      .body(bodyText);

    for (const e of pageEntries) {
      form.button(
        `#${e.rank} §f${e.displayName}\n§6${e.coins.toLocaleString()} coins §7(§b${e.diamonds} dia§7, §a${e.percentOfSupply}§7)`,
        "textures/items/gold_ingot"
      );
    }

    if (currentPage > 0) {
      form.button("§b« Previous Page", "textures/ui/left_arrow");
    }
    if (currentPage < totalPages - 1) {
      form.button("§bNext Page »", "textures/ui/right_arrow");
    }
    form.button("§cClose", "textures/ui/cancel");

    const res: ActionFormResponse = await form.show(player);
    if (res.canceled || res.selection === undefined) return;

    let buttonIndex = pageEntries.length;
    let prevIndex = -1;
    let nextIndex = -1;

    if (currentPage > 0) {
      prevIndex = buttonIndex++;
    }
    if (currentPage < totalPages - 1) {
      nextIndex = buttonIndex++;
    }

    if (res.selection === prevIndex) {
      await openTerminalLeaderboard(player, platform, currentPage - 1);
    } else if (res.selection === nextIndex) {
      await openTerminalLeaderboard(player, platform, currentPage + 1);
    }
  } finally {
    SessionManager.release(player);
  }
}
