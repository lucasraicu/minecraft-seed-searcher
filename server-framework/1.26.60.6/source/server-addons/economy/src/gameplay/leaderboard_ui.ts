import {friendlyItemName} from './item_presentation.js';
/**
 * Central Bank & Player Economy — Wealth Registry & Terminal UI
 * Paginated leaderboard supporting offline accounts, shared ranks on ties,
 * percentage calculation, cached computation, and paginated market directory.
 */

import { ActionFormData, type ActionFormResponse } from "@minecraft/server-ui";
import { world, type Player } from "@minecraft/server";
import type { EconomyPlatform } from "./types.js";
import { SessionManager } from "./validation.js";
import { handleFinancialCommand } from "./financial_gameplay.js";
import { requireBankAccess } from "./bank_access.js";
import {
  computeRankedWealthEntries,
  getVerifiedWealthRanking,
  type RankedWealthEntry,
} from "./verified_wealth_snapshot.js";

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
 * Uses the authoritative getVerifiedWealthRanking snapshot shared with daily announcements.
 */
export function getRankedLeaderboard(platform: EconomyPlatform, refresh = false): CachedLeaderboard {
  const ledger = platform.engine.getLedger();
  const now = Date.now();

  if (
    !refresh &&
    cachedLedger === ledger &&
    cachedLeaderboard &&
    cachedLeaderboard.generation === ledger.generation &&
    now - cachedLeaderboard.timestamp < CACHE_TTL_MS
  ) {
    return cachedLeaderboard;
  }

  // Count active lots
  let activeLotsCount = 0;
  for (const lot of ledger.lots.values()) {
    if (lot.status === "ACTIVE") activeLotsCount++;
  }

  const rankedAccounts = computeRankedWealthEntries(platform);
  let totalCoins = 0;
  for (const entry of rankedAccounts) {
    totalCoins += entry.totalWealth;
  }

  // Assign shared ranks for ties (1224 competition ranking)
  const rankedEntries: RankedAccountDisplay[] = [];
  let currentRank = 1;

  for (let i = 0; i < rankedAccounts.length; i++) {
    const acc = rankedAccounts[i];
    if (i > 0 && acc.totalWealth < rankedAccounts[i - 1].totalWealth) {
      currentRank = i + 1; // 1224 competition ranking
    }

    const diamonds = Math.floor(acc.totalWealth / 10);
    const pct =
      totalCoins > 0 ? ((acc.totalWealth / totalCoins) * 100).toFixed(1) + "%" : "0.0%";

    rankedEntries.push({
      rank: currentRank,
      accountId: acc.accountId,
      displayName: acc.displayName,
      coins: acc.totalWealth,
      diamonds,
      percentOfSupply: pct,
    });
  }

  cachedLedger = ledger;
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
        `§7Ranked by total wealth: available + pending earnings + request holds.\n` +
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

const STALL_PAGE_SIZE = 8;
const MAX_DIRECTORY_ITERATIONS = 50;

/**
 * Revalidates player identity, presence, bank access, and bank commissioning after awaits.
 */
function revalidateDirectoryContext(
  player: Player,
  platform: EconomyPlatform,
  boundAccountId: string
): boolean {
  try {
    if (!player.isValid) return false;
    if (platform.account(player) !== boundAccountId) {
      player.sendMessage("§cAccount identity changed. Please reopen the directory.");
      return false;
    }
    if (!requireBankAccess(player, platform)) return false;
    if (platform.bank.isMaintenance()) {
      player.sendMessage("§cCentral Bank entered maintenance mode.");
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Opens the Market Stall Directory from the Central Market Board wallboard.
 * Fully paginates focusable native forms, supports stall listing browse,
 * correctly manages session ownership across nested Crown Auction routes,
 * and revalidates identity/card/access after awaits.
 */
export async function openMarketBoardDirectory(
  player: Player,
  platform: EconomyPlatform,
  initialPage = 0
): Promise<void> {
  if (!player.isValid) return;

  const sessionPlayerId = player.id;
  const boundAccountId = platform.account(player);

  if (!revalidateDirectoryContext(player, platform, boundAccountId)) return;

  if (!SessionManager.acquire(sessionPlayerId, "market_board")) {
    player.sendMessage("§cAnother form is already active. Please finish it first.");
    return;
  }

  let ownsSession = true;
  try {
    let currentPage = Math.max(0, initialPage);

    for (let iter = 0; iter < MAX_DIRECTORY_ITERATIONS; iter++) {
      if (!revalidateDirectoryContext(player, platform, boundAccountId)) return;

      const ledger = platform.engine.getLedger();
      const allStalls = Array.from(ledger.stalls.values());
      const activeLots = Array.from(ledger.lots.values()).filter((l) => l.status === "ACTIVE");

      const totalPages = Math.max(1, Math.ceil(allStalls.length / STALL_PAGE_SIZE));
      currentPage = Math.max(0, Math.min(currentPage, totalPages - 1));

      const pageStalls = allStalls.slice(
        currentPage * STALL_PAGE_SIZE,
        (currentPage + 1) * STALL_PAGE_SIZE
      );

      const body =
        `§eCentral Market Stall Directory\n\n` +
        `§7Active Market Stalls: §f${allStalls.length}\n` +
        `§7Active Sale Lots: §f${activeLots.length}\n` +
        `§7Page: §f${currentPage + 1} / ${totalPages}\n\n` +
        `Browse stalls to view listed goods or check the daily Crown Auction:`;

      const form = new ActionFormData()
        .title("§6Market Stall Directory")
        .body(body);

      // Add stall buttons for current page
      for (let i = 0; i < pageStalls.length; i++) {
        const stall = pageStalls[i];
        const owner = ledger.accounts.get(stall.ownerAccountId)?.displayName ?? "Merchant";
        const stallLots = activeLots.filter((l) => l.stallId === stall.stallId).length;
        const globalIdx = currentPage * STALL_PAGE_SIZE + i + 1;
        form.button(`§e#${globalIdx} ${stall.displayName}\n§7${owner} • ${stallLots} lot(s)`);
      }

      let btnIndex = pageStalls.length;
      let prevIndex = -1;
      let nextIndex = -1;

      if (currentPage > 0) {
        prevIndex = btnIndex++;
        form.button("§b« Previous Page", "textures/ui/left_arrow");
      }
      if (currentPage < totalPages - 1) {
        nextIndex = btnIndex++;
        form.button("§bNext Page »", "textures/ui/right_arrow");
      }

      const auctionIndex = btnIndex++;
      form.button("§6Browse Crown Auction", "textures/ui/icon_recipe_nature");

      const closeIndex = btnIndex++;
      form.button("§cClose", "textures/ui/cancel");

      const res: ActionFormResponse = await form.show(player);
      if (res.canceled || res.selection === undefined) return;

      // Revalidate after form await
      if (!revalidateDirectoryContext(player, platform, boundAccountId)) return;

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

      if (res.selection === auctionIndex) {
        // Release market_board session BEFORE routing so Crown Auction can acquire its session
        ownsSession = false;
        SessionManager.release(sessionPlayerId);
        await handleFinancialCommand(player, "!auction");
        return;
      }

      // Stall selected (res.selection < pageStalls.length)
      if (res.selection < pageStalls.length) {
        const selectedStall = pageStalls[res.selection];
        const subAction = await openStallDetailsView(player, selectedStall, platform, boundAccountId);
        if (subAction === "back") {
          continue; // seamlessly redisplay directory at currentPage
        }
        return; // "close" or canceled
      }
    }
  } finally {
    if (ownsSession) {
      SessionManager.release(sessionPlayerId);
    }
  }
}

/**
 * Shows detailed listings for a selected market stall.
 * Revalidates after awaits, displays lot details with preview/count/pricing,
 * and returns "back" or "close" to the directory loop without session thrashing.
 */
async function openStallDetailsView(
  player: Player,
  stall: any,
  platform: EconomyPlatform,
  boundAccountId: string
): Promise<"back" | "close"> {
  if (!revalidateDirectoryContext(player, platform, boundAccountId)) return "close";

  const ledger = platform.engine.getLedger();
  const currentStall = ledger.stalls.get(stall.stallId);
  if (!currentStall) {
    player.sendMessage("§cStall is no longer registered in the market directory.");
    return "back";
  }

  const owner = ledger.accounts.get(currentStall.ownerAccountId)?.displayName ?? "Merchant";
  const lots = Array.from(ledger.lots.values()).filter(
    (l) => l.stallId === currentStall.stallId && l.status === "ACTIVE"
  );
  const loc = currentStall.location
    ? `§7Location: §f(${currentStall.location.x}, ${currentStall.location.y}, ${currentStall.location.z})`
    : "";

  let body =
    `§e${currentStall.displayName}\n` +
    `§7Owner: §f${owner}\n` +
    `${loc}\n` +
    `§7Active Listings: §f${lots.length}\n\n`;

  if (lots.length === 0) {
    body += `§8(No items currently listed for sale)`;
  } else {
    body += `§fCurrent Lots for Sale:\n`;
    for (const lot of lots) {
      const name = lot.itemPreview?.nameTag || (lot.itemPreview?.typeId ? friendlyItemName(lot.itemPreview.typeId) : "Item");
      body += `• §e${name} §7x${lot.count} — §6${lot.priceCoins} coins\n`;
    }
  }

  const form = new ActionFormData()
    .title(`§6${currentStall.displayName}`)
    .body(body)
    .button("§a« Back to Directory", "textures/ui/left_arrow")
    .button("§cClose", "textures/ui/cancel");

  const res: ActionFormResponse = await form.show(player);
  if (res.canceled || res.selection === undefined || res.selection === 1) {
    return "close";
  }

  if (res.selection === 0) {
    return "back";
  }

  return "close";
}
