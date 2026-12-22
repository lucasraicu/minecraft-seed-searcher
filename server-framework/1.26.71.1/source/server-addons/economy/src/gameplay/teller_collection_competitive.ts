import { CROWN_LOTS } from '../core/auction_calendar.js';
import { CombatTrophies, type TrophyRecord } from '../core/combat_trophies.js';
import { WeeklyHuntingCaches, type HuntingCacheRecord } from '../core/weekly_cache.js';
import { prepareTrophy } from '../runtime/combat_trophies.js';
import { gameplayPlayers } from '../runtime/map_surveyor_identity.js';
import { changeMenuInventory } from '../runtime/menu_inventory.js';
import { prepareNativeHuntingCache } from '../runtime/weekly_cache.js';
import { hasAccountBankCard, requireBankAccess } from './bank_access.js';
import { lotIcon } from './crown_auction_ui.js';
import { crownFinancePort } from './crown_finance_adapter.js';
import { financialServices, type Installed } from './financial_gameplay.js';
import { itemIcon } from './item_presentation.js';
import { sanitizePlayerDisplayName } from './slayer_standings.js';
import type {
  TellerCollectionContext,
  TellerCollectionResult,
  TellerCollectionTarget,
} from './teller_collection_types.js';
import type { EconomyPlatform } from './types.js';

interface QuotedCrownClaim {
  readonly id: string;
  readonly day: number;
  readonly revision: number;
  readonly status: 'PENDING';
  readonly winningBidCoins: number;
  readonly settledAt: number;
  readonly units: number;
}

interface QuotedHuntingCache {
  readonly id: string;
  readonly revision: number;
  readonly status: 'PENDING';
  readonly catalog: string;
  readonly format: HuntingCacheRecord['format'];
  readonly units: number;
}

interface QuotedTrophy {
  readonly key: string;
  readonly poster: string;
  readonly target: string;
  readonly hunter: string;
  readonly streak: number;
  readonly timestamp: number;
  readonly status: 'PENDING';
  readonly receiptId: string | undefined;
  readonly units: number;
}

function isContextValid(context: TellerCollectionContext): boolean {
  try {
    return (
      context.player?.isValid === true &&
      context.valid() === true &&
      context.platform.account(context.player) === context.account
    );
  } catch {
    return false;
  }
}

function hasSessionAndCardAccess(context: TellerCollectionContext): boolean {
  try {
    if (
      !isContextValid(context) ||
      !gameplayPlayers().some(p => p.id === context.player.id && p === context.player) ||
      context.platform.bank.isMaintenance() !== false ||
      context.platform.engine.getBankCommission()?.commissioned !== true ||
      !context.platform.bank.canUseTeller(context.player)
    ) {
      return false;
    }
    if (context.platform.engine.getConfig?.()?.storageBackend === 'cow') {
      const acc = context.platform.engine.getAccount(context.account);
      if (!acc?.bankCardActivated || !hasAccountBankCard(context.player, context.account)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function hasInstalledServiceAccess(state: Installed, context: TellerCollectionContext): boolean {
  try {
    const current = financialServices();
    return (
      current === state &&
      current.platform === context.platform &&
      hasSessionAndCardAccess(context) &&
      current.gateway.ready &&
      requireBankAccess(context.player, context.platform)
    );
  } catch {
    return false;
  }
}

function displayName(platform: EconomyPlatform, accountId: string): string {
  return sanitizePlayerDisplayName(platform.engine.getAccount(accountId)?.displayName ?? 'Player');
}

function crownGroupLabel(quoted: readonly QuotedCrownClaim[]): string {
  if (quoted.length !== 1) return 'Auction winnings';
  const rawName = CROWN_LOTS[quoted[0].day - 1]?.name;
  if (!rawName) return 'Auction winnings';
  const safeName = sanitizePlayerDisplayName(rawName, 24);
  return safeName && safeName !== 'Unknown' ? `Auction: ${safeName}` : 'Auction winnings';
}

function trophyGroupLabel(platform: EconomyPlatform, quoted: readonly QuotedTrophy[]): string {
  if (quoted.length !== 1) return 'Bounty trophies';
  try {
    const rawTarget = platform.engine.getAccount(quoted[0].target)?.displayName;
    if (!rawTarget || !rawTarget.trim()) return 'Bounty trophy';
    const safeTarget = sanitizePlayerDisplayName(rawTarget, 16);
    if (!safeTarget || safeTarget === 'Unknown') return 'Bounty trophy';
    return `Trophy: ${safeTarget}'s Head`;
  } catch {
    return 'Bounty trophy';
  }
}

function finalizeGroupResult(
  delivered: number,
  total: number,
  flags: { hasStale?: boolean; hasWaiting?: boolean; hasUnavailable?: boolean } = {}
): TellerCollectionResult {
  if (delivered === total) return { status: 'collected', delivered };
  if (delivered > 0) {
    if (flags.hasWaiting || flags.hasUnavailable) return { status: 'partial', delivered };
    if (flags.hasStale) return { status: 'stale', delivered };
    return { status: 'partial', delivered };
  }
  if (flags.hasStale) return { status: 'stale', delivered: 0 };
  if (flags.hasUnavailable && !flags.hasWaiting) return { status: 'unavailable', delivered: 0 };
  return { status: 'waiting', delivered: 0 };
}

function guardProvesAccessLost(
  context: TellerCollectionContext,
  canAccessBeforeWrites: () => boolean
): boolean {
  try {
    return !isContextValid(context) || !canAccessBeforeWrites();
  } catch {
    return false;
  }
}

async function runDeferredCollection(
  context: TellerCollectionContext,
  work: (reportDelivered: (units: number) => void) => TellerCollectionResult,
  canAccessBeforeWrites: () => boolean = () => isContextValid(context)
): Promise<TellerCollectionResult> {
  try {
    if (!isContextValid(context) || !canAccessBeforeWrites()) {
      return { status: 'access-lost', delivered: 0 };
    }
  } catch {
    return { status: 'held', delivered: 0 };
  }
  let started = false;
  let delivered = 0;
  try {
    return await changeMenuInventory(context.player, () => {
      started = true;
      return work(units => {
        if (Number.isSafeInteger(units) && units > 0) {
          delivered += units;
        }
      });
    });
  } catch {
    if (!started && guardProvesAccessLost(context, canAccessBeforeWrites)) {
      return { status: 'access-lost', delivered: 0 };
    }
    return { status: 'held', delivered };
  }
}

function buildCrownTarget(context: TellerCollectionContext): TellerCollectionTarget | undefined {
  if (!context.platform.engine.getAccount(context.account)) return undefined;

  const tellerAccess = (): boolean => {
    try {
      return isContextValid(context) && context.platform.bank.canUseTeller(context.player);
    } catch {
      return false;
    }
  };

  const port = crownFinancePort(context.player, context.platform, tellerAccess);
  let snapshotClaims: ReturnType<typeof port.snapshot>['claims'];
  try {
    snapshotClaims = port.snapshot(context.account).claims;
  } catch {
    return undefined;
  }

  const ledgerClaims = context.platform.engine.getLedger().auctionClaims;
  const quoted: QuotedCrownClaim[] = [];
  for (const claim of snapshotClaims) {
    if (claim.status !== 'PENDING') continue;
    const raw = ledgerClaims.get(claim.id);
    if (!raw || raw.winnerAccountId !== context.account || raw.status !== 'PENDING') continue;
    // Quote 1 reward unit per atomic deliverCrownClaim boundary so progress matches quote units.
    quoted.push({
      id: claim.id,
      day: claim.day,
      revision: claim.revision,
      status: 'PENDING',
      winningBidCoins: raw.winningBidAmount,
      settledAt: raw.settledAt,
      units: 1,
    });
  }
  if (!quoted.length) return undefined;

  const totalQuantity = quoted.reduce((sum, item) => sum + item.units, 0);

  const checkLiveClaim = (item: QuotedCrownClaim): 'ok' | 'held' | 'stale' => {
    if (!context.platform.engine.getAccount(context.account)) return 'stale';
    const snap = port.snapshot(context.account).claims;
    const fresh = snap.find(c => c.id === item.id);
    const raw = context.platform.engine.getLedger().auctionClaims.get(item.id);
    if (!raw || raw.winnerAccountId !== context.account) return 'stale';
    if (raw.status === 'BLOCKED' || raw.status === 'DELIVERY_INTENT') return 'held';
    if (raw.status !== 'PENDING' && raw.status !== 'CLAIMED' && raw.operationId !== undefined) return 'held';
    if (
      !fresh ||
      fresh.status !== item.status ||
      fresh.revision !== item.revision ||
      fresh.day !== item.day ||
      raw.winningBidAmount !== item.winningBidCoins ||
      raw.settledAt !== item.settledAt
    ) {
      return 'stale';
    }
    return 'ok';
  };

  return {
    kind: 'auction',
    key: 'auction',
    label: crownGroupLabel(quoted),
    quantity: totalQuantity,
    icon: lotIcon(quoted[0].day) ?? 'textures/blocks/chest_front',
    collect: () =>
      runDeferredCollection(
        context,
        reportDelivered => {
          if (!tellerAccess() || !hasSessionAndCardAccess(context)) {
            return { status: 'access-lost', delivered: 0 };
          }

          for (const item of quoted) {
            const check = checkLiveClaim(item);
            if (check === 'held') return { status: 'held', delivered: 0 };
          }
          if (!port.access(context.player, 'claims').allowed) {
            return { status: 'access-lost', delivered: 0 };
          }

          let delivered = 0;
          let hasStale = false;
          let hasWaiting = false;
          for (let i = 0; i < quoted.length; i++) {
            const item = quoted[i];
            if (i > 0 && (!tellerAccess() || !port.access(context.player, 'claims').allowed)) {
              return { status: 'access-lost', delivered };
            }
            const check = checkLiveClaim(item);
            if (check === 'held') return { status: 'held', delivered };
            if (check === 'stale') {
              hasStale = true;
              continue;
            }

            const rawBefore = context.platform.engine.getLedger().auctionClaims.get(item.id);
            const expectedLot = rawBefore ? CROWN_LOTS[rawBefore.day - 1] : undefined;
            if (!rawBefore || !expectedLot || rawBefore.catalogVersion !== 1 || rawBefore.rewardSpec !== JSON.stringify(expectedLot)) {
              return { status: 'held', delivered };
            }

            const outcome = port.claim({
              accountId: context.account,
              claimId: item.id,
              expectedRevision: item.revision,
            });
            if (outcome.ok) {
              delivered += item.units;
              reportDelivered(item.units);
              continue;
            }

            const engine = context.platform.engine;
            const after = engine.getLedger().auctionClaims.get(item.id);
            const engineHealthy =
              !engine.isFrozen?.() &&
              !engine.isAccountFenced?.(context.account) &&
              engine.getDiagnostics()?.healthy === true &&
              (engine.getFencedOpIds?.().length ?? 0) === 0;

            // If CLAIMED is observed while port.claim returned !ok, a post-delivery commit failed.
            if (
              !after ||
              after.status !== 'PENDING' ||
              after.operationId !== undefined ||
              !engineHealthy
            ) {
              return { status: 'held', delivered };
            }

            if (!tellerAccess() || !port.access(context.player, 'claims').allowed) {
              return { status: 'access-lost', delivered };
            }
            hasWaiting = true;
            // Otherwise after.status === 'PENDING' and operationId === undefined: proven no-delivery reset or unqualified/capacity.
          }

          return finalizeGroupResult(delivered, totalQuantity, { hasStale, hasWaiting });
        },
        () => tellerAccess() && hasSessionAndCardAccess(context)
      ),
  };
}

function buildCacheTarget(context: TellerCollectionContext): TellerCollectionTarget | undefined {
  const state = financialServices();
  if (!state || state.platform !== context.platform) return undefined;

  const caches = new WeeklyHuntingCaches(state.gateway);
  const seen = new Set<string>();
  const quoted: QuotedHuntingCache[] = [];

  try {
    for (let page = 0; ; page++) {
      const batch = caches.availablePage(context.account, page);
      for (const row of batch.records) {
        if (seen.has(row.id) || row.status !== 'PENDING' || !caches.canCollect(row, context.account)) continue;
        seen.add(row.id);
        quoted.push({
          id: row.id,
          revision: row.revision,
          status: 'PENDING',
          catalog: row.catalog,
          format: row.format,
          units: 1,
        });
      }
      if (page + 1 >= batch.pages) break;
    }
  } catch {
    return undefined;
  }

  if (!quoted.length) return undefined;
  const totalQuantity = quoted.reduce((sum, item) => sum + item.units, 0);

  const checkLiveCache = (
    currentCaches: WeeklyHuntingCaches,
    item: QuotedHuntingCache
  ): { state: 'ok'; record: HuntingCacheRecord } | { state: 'held' } | { state: 'stale' } => {
    let fresh: HuntingCacheRecord;
    try {
      fresh = currentCaches.record(item.id);
    } catch {
      return { state: 'stale' };
    }
    if (fresh.status === 'INTENT' || fresh.status === 'HELD') return { state: 'held' };
    if (
      fresh.status !== item.status ||
      fresh.revision !== item.revision ||
      fresh.catalog !== item.catalog ||
      fresh.format !== item.format ||
      !currentCaches.canCollect(fresh, context.account)
    ) {
      return { state: 'stale' };
    }
    return { state: 'ok', record: fresh };
  };

  return {
    kind: 'cache',
    key: 'cache',
    label: 'Hunting caches',
    quantity: totalQuantity,
    icon: 'textures/blocks/chest_front',
    collect: () =>
      runDeferredCollection(
        context,
        reportDelivered => {
          const currentState = financialServices();
          if (currentState !== state || currentState.platform !== context.platform || !hasSessionAndCardAccess(context)) {
            return { status: 'access-lost', delivered: 0 };
          }

          const currentCaches = new WeeklyHuntingCaches(state.gateway);
          const initialChecks = new Map<string, ReturnType<typeof checkLiveCache>>();
          for (const item of quoted) {
            const check = checkLiveCache(currentCaches, item);
            if (check.state === 'held') return { status: 'held', delivered: 0 };
            initialChecks.set(item.id, check);
          }
          if (!hasInstalledServiceAccess(state, context)) {
            return { status: 'access-lost', delivered: 0 };
          }

          const qualified = context.platform.isNativeHuntingCacheQualified?.() === true;
          if (!qualified) {
            const allStale = quoted.every(item => initialChecks.get(item.id)?.state === 'stale');
            return { status: allStale ? 'stale' : 'unavailable', delivered: 0 };
          }

          let delivered = 0;
          let hasStale = false;
          let hasWaiting = false;
          let hasUnavailable = false;
          for (let i = 0; i < quoted.length; i++) {
            const item = quoted[i];
            if (i > 0 && !hasInstalledServiceAccess(state, context)) {
              return { status: 'access-lost', delivered };
            }
            const check = i === 0 ? initialChecks.get(item.id)! : checkLiveCache(currentCaches, item);
            if (check.state === 'held') return { status: 'held', delivered };
            if (check.state === 'stale') {
              hasStale = true;
              continue;
            }
            const fresh = check.record;

            let plan: ReturnType<typeof prepareNativeHuntingCache>;
            try {
              plan = prepareNativeHuntingCache(
                context.player,
                fresh,
                () => {
                  try {
                    return hasInstalledServiceAccess(state, context) && currentCaches.record(fresh.id).recipient === context.account;
                  } catch {
                    return false;
                  }
                },
                qualified,
                context.account
              );
            } catch {
              if (!hasInstalledServiceAccess(state, context)) {
                return { status: 'access-lost', delivered };
              }
              // Prepare happens before any gateway intent: error here proves zero delivery (unqualified native item or unsupported container).
              hasUnavailable = true;
              continue;
            }

            let outcome: HuntingCacheRecord['status'];
            try {
              outcome = currentCaches.claim(context.account, fresh.id, plan, Date.now());
            } catch {
              return { status: 'held', delivered };
            }

            if (outcome === 'COLLECTED' || outcome === 'DELIVERED') {
              delivered += item.units;
              reportDelivered(item.units);
            } else if (outcome === 'PENDING') {
              if (!hasInstalledServiceAccess(state, context)) {
                return { status: 'access-lost', delivered };
              }
              // Proven capacity shortfall or NOT_DELIVERED before any slot write; continue so smaller caches can still fit.
              hasWaiting = true;
            } else {
              return { status: 'held', delivered };
            }
          }

          return finalizeGroupResult(delivered, totalQuantity, { hasStale, hasWaiting, hasUnavailable });
        },
        () => financialServices() === state && hasSessionAndCardAccess(context)
      ),
  };
}

function buildTrophyTarget(context: TellerCollectionContext): TellerCollectionTarget | undefined {
  const state = financialServices();
  if (!state || state.platform !== context.platform) return undefined;
  if (!state.deathProducer || !state.classify || !state.gateway.ready) return undefined;

  const hasTrophyAccess = (): boolean =>
    hasInstalledServiceAccess(state, context) &&
    state.deathProducer &&
    Boolean(state.classify);

  const trophies = new CombatTrophies(state.gateway);
  let records: TrophyRecord[];
  try {
    records = trophies.records(context.account);
  } catch {
    return undefined;
  }

  const quoted: QuotedTrophy[] = [];
  for (const record of records) {
    if (record.status !== 'PENDING' || record.poster !== context.account) continue;
    quoted.push({
      key: record.key,
      poster: record.poster,
      target: record.target,
      hunter: record.hunter,
      streak: record.streak,
      timestamp: record.timestamp,
      status: 'PENDING',
      receiptId: record.receiptId,
      units: 1,
    });
  }
  if (!quoted.length) return undefined;

  const totalQuantity = quoted.reduce((sum, item) => sum + item.units, 0);

  const checkLiveTrophy = (
    liveRecords: readonly TrophyRecord[],
    item: QuotedTrophy
  ): { state: 'ok'; record: TrophyRecord } | { state: 'held' } | { state: 'stale' } => {
    const fresh = liveRecords.find(r => r.key === item.key);
    if (!fresh) return { state: 'stale' };
    if (fresh.status === 'INTENT' || fresh.status === 'HELD') return { state: 'held' };
    if (
      fresh.poster !== context.account ||
      fresh.status !== item.status ||
      fresh.receiptId !== item.receiptId ||
      fresh.target !== item.target ||
      fresh.hunter !== item.hunter ||
      fresh.streak !== item.streak ||
      fresh.timestamp !== item.timestamp
    ) {
      return { state: 'stale' };
    }
    return { state: 'ok', record: fresh };
  };

  return {
    kind: 'trophy',
    key: 'trophy',
    label: trophyGroupLabel(context.platform, quoted),
    quantity: totalQuantity,
    icon: itemIcon('minecraft:player_head'),
    collect: () =>
      runDeferredCollection(
        context,
        reportDelivered => {
          const currentState = financialServices();
          if (
            currentState !== state ||
            currentState.platform !== context.platform ||
            !currentState.deathProducer ||
            !currentState.classify ||
            !hasSessionAndCardAccess(context)
          ) {
            return { status: 'access-lost', delivered: 0 };
          }

          const currentTrophies = new CombatTrophies(state.gateway);
          let liveRecords: TrophyRecord[];
          try {
            liveRecords = currentTrophies.records(context.account);
          } catch {
            return { status: 'held', delivered: 0 };
          }

          const initialChecks = new Map<string, ReturnType<typeof checkLiveTrophy>>();
          for (const item of quoted) {
            const check = checkLiveTrophy(liveRecords, item);
            if (check.state === 'held') return { status: 'held', delivered: 0 };
            initialChecks.set(item.key, check);
          }
          if (!hasTrophyAccess()) {
            return { status: 'access-lost', delivered: 0 };
          }

          let delivered = 0;
          let hasStale = false;
          let hasWaiting = false;
          for (let i = 0; i < quoted.length; i++) {
            const item = quoted[i];
            let check: ReturnType<typeof checkLiveTrophy>;
            if (i === 0) {
              check = initialChecks.get(item.key)!;
            } else {
              if (!hasTrophyAccess()) {
                return { status: 'access-lost', delivered };
              }
              let nextRecords: TrophyRecord[];
              try {
                nextRecords = currentTrophies.records(context.account);
              } catch {
                return { status: 'held', delivered };
              }
              check = checkLiveTrophy(nextRecords, item);
            }
            if (check.state === 'held') return { status: 'held', delivered };
            if (check.state === 'stale') {
              hasStale = true;
              continue;
            }
            const fresh = check.record;

            let plan: ReturnType<typeof prepareTrophy>;
            try {
              // Re-prepare per item against the live inventory after any preceding trophy delivery.
              plan = prepareTrophy(
                context.player,
                fresh,
                {
                  target: displayName(context.platform, fresh.target),
                  hunter: displayName(context.platform, fresh.hunter),
                },
                () => hasTrophyAccess()
              );
            } catch {
              if (!hasTrophyAccess()) {
                return { status: 'access-lost', delivered };
              }
              hasWaiting = true;
              continue;
            }

            let outcome: TrophyRecord['status'];
            try {
              outcome = currentTrophies.claim(context.account, fresh.key, plan, Date.now());
            } catch {
              return { status: 'held', delivered };
            }

            if (outcome === 'DELIVERED') {
              delivered += item.units;
              reportDelivered(item.units);
            } else if (outcome === 'PENDING') {
              if (!hasTrophyAccess()) {
                return { status: 'access-lost', delivered };
              }
              hasWaiting = true;
            } else {
              return { status: 'held', delivered };
            }
          }

          return finalizeGroupResult(delivered, totalQuantity, { hasStale, hasWaiting });
        },
        () =>
          financialServices() === state &&
          Boolean(state.deathProducer && state.classify) &&
          hasSessionAndCardAccess(context)
      ),
  };
}

/** Quotes collectible competitive reward groups (Crown winnings, Hunting Caches, bounty trophies)
 * by value and defers native inventory writes inside changeMenuInventory with full revalidation. */
export function listCompetitiveCollectionTargets(context: TellerCollectionContext): TellerCollectionTarget[] {
  if (!isContextValid(context)) return [];
  const targets: TellerCollectionTarget[] = [];
  const crown = buildCrownTarget(context);
  if (crown) targets.push(crown);
  const cache = buildCacheTarget(context);
  if (cache) targets.push(cache);
  const trophy = buildTrophyTarget(context);
  if (trophy) targets.push(trophy);
  return targets;
}
