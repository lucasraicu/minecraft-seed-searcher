import { system, world, type Player } from '@minecraft/server';
import type { EconomyPlatform } from './types.js';

/** Commit captured acknowledgement before display; newly completed sales stay unread. */
export function showCapturedSaleNotice(player: Player, platform: EconomyPlatform): void {
  if (!player.isValid || platform.engine.getConfig?.()?.storageBackend !== 'cow') return;
  const accountId = platform.account(player);
  const snapshot = platform.engine.captureSaleNotice(accountId);
  if (!snapshot) return;
  const result = platform.engine.acknowledgeSaleNotice(accountId, snapshot);
  if (!result.ok) return;
  player.sendMessage(`§a[Market] ${snapshot.count} completed sale${snapshot.count === 1 ? '' : 's'}: ${snapshot.grossCoins} coins gross, ${snapshot.taxCoins} tax, ${snapshot.netCoins} pending earnings${snapshot.charterRebateCoins?` plus ${snapshot.charterRebateCoins} Charter rebate coins`:''}. Collect earnings at a teller.`);
}

const publicText = (value: string) => value.replace(/§./g, '').replace(/[\r\n\x00-\x1f]/g, ' ').slice(0, 160);

/** Claim-before-send is deliberately at-most-once, matching the user's crash policy. */
export function publishNextCompletedSale(platform: EconomyPlatform): void {
  if (platform.engine.getConfig?.()?.storageBackend !== 'cow') return;
  const claimed = platform.engine.claimNextSaleAnnouncement();
  if (!claimed.ok || !claimed.value) return;
  const sale = claimed.value;
  world.sendMessage(`§a[Market] ${publicText(sale.buyerDisplayName)} bought ${sale.count}× ${publicText(sale.itemDisplayName)} from ${publicText(sale.sellerDisplayName)} for ${sale.priceCoins} coins.`);
}

/**
 * Whether the empty announcement poll may skip financial entry. Entering readiness (checkReady ->
 * enterFinancial -> EveningCoordinator.beforeEntry) also advances evening/weekly settlement. The
 * 20-tick financial gameplay interval (financial_gameplay.ts, `state.evening.tick()`) owns that work
 * only while the Bank is commissioned and out of maintenance, so in any other state the poll keeps its
 * original call. A pending durable sale always takes the original authoritative path.
 */
export function shouldEnterSaleAnnouncement(platform: EconomyPlatform): boolean {
  try {
    if (platform.engine.hasPendingSaleAnnouncement()) return true;
    return platform.engine.getBankCommission()?.commissioned !== true || platform.bank.isMaintenance() !== false;
  } catch {
    return true; // An unreadable gate falls back to the original authoritative call.
  }
}

/** One 10-tick announcement slice: skips the financial scope when nothing is pending and settlement is scheduled elsewhere. */
export function pollSaleAnnouncement(platform: EconomyPlatform): void {
  if (platform.engine.getConfig?.()?.storageBackend !== 'cow') return;
  if (!shouldEnterSaleAnnouncement(platform)) return;
  publishNextCompletedSale(platform);
}

export function installSaleNotices(platform: EconomyPlatform): void {
  world.afterEvents.playerSpawn.subscribe(({ player }) => system.run(() => {
    try { showCapturedSaleNotice(player, platform); } catch { /* Durable unread state is retried on teller/card access. */ }
  }));
  // One claim per slice bounds work; no taxes or private net values enter public chat.
  system.runInterval(() => {
    try { pollSaleAnnouncement(platform); } catch { /* A saved send attempt is never retried after an uncertain broadcast. */ }
  }, 10);
}
