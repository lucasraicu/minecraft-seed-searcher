import type { Player } from '@minecraft/server';
import { SpecialRequestError, type SpecialRequest } from '../core/special_requests_engine.js';
import type { QuarantineRecord } from '../core/types.js';
import { changeMenuInventory } from '../runtime/menu_inventory.js';
import { RequestCustodyError } from '../runtime/request_custody.js';
import { requireBankAccess } from './bank_access.js';
import { friendlyItemName, itemIcon } from './item_presentation.js';
import type {
  TellerCollectionContext,
  TellerCollectionResult,
  TellerCollectionTarget,
} from './teller_collection_types.js';
import type { EconomyPlatform } from './types.js';

const MAX_CARGO_STEPS = 128;

function cleanPlainText(value: string | undefined): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/§./g, '')
    .replace(/§/g, '')
    .replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function recoveryLabel(entry: QuarantineRecord): string {
  const cargoName = cleanPlainText(entry.cargo?.name);
  if (cargoName) return cargoName;
  const tagName = cleanPlainText(entry.itemPreview.nameTag);
  if (tagName) return tagName;
  return cleanPlainText(friendlyItemName(entry.itemPreview.typeId)) || 'Recovered item';
}

function requestLabel(job: SpecialRequest): string {
  return cleanPlainText(friendlyItemName(job.item.typeId)) || 'Requested item';
}

function hasValidTellerContext(
  player: Player,
  platform: EconomyPlatform,
  account: string,
  valid: () => boolean
): boolean {
  try {
    if (!player?.isValid || !account) return false;
    if (platform.account(player) !== account) return false;
    return valid() === true;
  } catch {
    return false;
  }
}

function hasSessionAccountMatch(player: Player, platform: EconomyPlatform, account: string): boolean {
  try {
    return Boolean(player?.isValid && account && platform.account(player) === account);
  } catch {
    return false;
  }
}

/**
 * Deterministic by-value fingerprint of a recovery entry, including cargo component
 * definitions and per-piece delivery progress.
 */
function recoveryFingerprint(entry: QuarantineRecord): string {
  return JSON.stringify({
    recoveryId: entry.recoveryId,
    ownerAccountId: entry.ownerAccountId,
    opId: entry.opId,
    originStallId: entry.originStallId ?? null,
    escrowSlotKey: entry.escrowSlotKey,
    status: entry.status,
    count: entry.count,
    reason: entry.reason,
    createdAt: entry.createdAt,
    claimedAt: entry.claimedAt ?? null,
    itemPreview: {
      typeId: entry.itemPreview.typeId,
      amount: entry.itemPreview.amount,
      nameTag: entry.itemPreview.nameTag ?? null,
      damage: entry.itemPreview.damage ?? null,
      maxDamage: entry.itemPreview.maxDamage ?? null,
      enchantmentsSummary: entry.itemPreview.enchantmentsSummary ?? null,
      lore: entry.itemPreview.lore ?? null,
      potion: entry.itemPreview.potion ?? null,
    },
    cargo: entry.cargo
      ? {
          version: entry.cargo.version,
          name: entry.cargo.name,
          components: entry.cargo.components.map((component) => ({
            quantity: component.quantity,
            nativeMaxStack: component.nativeMaxStack,
            identity: component.identity,
            typeId: component.preview.typeId,
            amount: component.preview.amount,
          })),
          pieces: entry.cargo.pieces.map((piece) => ({
            copyId: piece.copyId,
            component: piece.component,
            escrowSlotKey: piece.escrowSlotKey,
            count: piece.count,
            delivered: piece.delivered,
            phase: piece.phase,
          })),
        }
      : null,
  });
}

function findRecoveryEntry(
  platform: EconomyPlatform,
  account: string,
  recoveryId: string
): QuarantineRecord | undefined {
  return platform.engine.getRecoveryEntries(account).find((row) => row.recoveryId === recoveryId);
}

function classifyRecoveryError(code: string, delivered: number): TellerCollectionResult {
  switch (code) {
    case 'INSUFFICIENT_ITEM_SPACE':
      return { status: delivered > 0 ? 'partial' : 'waiting', delivered };
    case 'RECOVERY_NOT_FOUND':
    case 'RECOVERY_ALREADY_CLAIMED':
      return { status: 'stale', delivered };
    case 'QUARANTINE_ERROR':
    case 'RECOVERY_BLOCKED':
    case 'READ_ONLY_MODE':
    case 'GATEWAY_FROZEN':
    case 'STORAGE_ERROR':
    case 'ESCROW_ERROR':
    case 'CORRUPTED_DATA':
    case 'LOCK_CONTENTION':
    default:
      return { status: 'held', delivered };
  }
}

function createEarningsTarget(
  player: Player,
  platform: EconomyPlatform,
  account: string,
  valid: () => boolean,
  expectedRevision: number,
  quotedCoins: number
): TellerCollectionTarget {
  return {
    kind: 'earnings',
    key: `earnings:${account}:${expectedRevision}`,
    label: 'Sale earnings',
    quantity: quotedCoins,
    icon: 'textures/items/gold_ingot',
    collect: async (): Promise<TellerCollectionResult> => {
      if (!hasValidTellerContext(player, platform, account, valid)) {
        return { status: 'access-lost', delivered: 0 };
      }
      if (platform.engine.isFrozen?.() || platform.engine.isAccountFenced?.(account)) {
        return { status: 'held', delivered: 0 };
      }
      const current = platform.engine.getBalance(account);
      if (!current.ok) {
        return { status: 'stale', delivered: 0 };
      }
      if (current.value.pendingCoins !== quotedCoins) {
        return { status: 'stale', delivered: 0 };
      }

      const result = platform.engine.collectEarnings(account, current.value.revision);
      if (!result.ok) {
        switch (result.error.code) {
          case 'STALE_REVISION':
          case 'ACCOUNT_NOT_FOUND':
            return { status: 'stale', delivered: 0 };
          case 'READ_ONLY_MODE':
          case 'GATEWAY_FROZEN':
          case 'STORAGE_ERROR':
          case 'QUARANTINE_ERROR':
          case 'CORRUPTED_DATA':
          case 'LOCK_CONTENTION':
          default:
            return { status: 'held', delivered: 0 };
        }
      }

      const delivered = result.value.collectedCoins;
      if (delivered <= 0) {
        return { status: 'stale', delivered: 0 };
      }
      try {
        platform.bank?.refreshDisplays?.();
      } catch {
        // Best-effort UI refresh must never mask a committed ledger payout.
      }
      if (delivered < quotedCoins) {
        return { status: 'partial', delivered };
      }
      return { status: 'collected', delivered };
    },
  };
}

function validateRecoveryForClaim(
  player: Player,
  platform: EconomyPlatform,
  account: string,
  valid: () => boolean,
  recoveryId: string,
  expectedFingerprint: string,
  delivered: number,
  expectedRemaining?: number
): TellerCollectionResult | undefined {
  if (!hasValidTellerContext(player, platform, account, valid)) {
    return { status: 'access-lost', delivered };
  }
  const entry = findRecoveryEntry(platform, account, recoveryId);
  if (!entry) return { status: 'stale', delivered };
  if (entry.status === 'BLOCKED') return { status: 'held', delivered };
  if (
    entry.status !== 'PENDING' ||
    (expectedRemaining !== undefined && entry.count !== expectedRemaining) ||
    recoveryFingerprint(entry) !== expectedFingerprint
  ) {
    return { status: 'stale', delivered };
  }
  if (platform.engine.isFrozen?.() || platform.engine.isAccountFenced?.(account)) {
    return { status: 'held', delivered };
  }
  return undefined;
}

async function collectSingleRecovery(
  player: Player,
  platform: EconomyPlatform,
  account: string,
  valid: () => boolean,
  recoveryId: string,
  quotedCount: number,
  expectedFingerprint: string
): Promise<TellerCollectionResult> {
  const preError = validateRecoveryForClaim(
    player,
    platform,
    account,
    valid,
    recoveryId,
    expectedFingerprint,
    0
  );
  if (preError) return preError;

  let writeAttempted = false;
  let confirmedDelivered = 0;
  try {
    return await changeMenuInventory(player, () => {
      const callbackPreError = validateRecoveryForClaim(
        player,
        platform,
        account,
        valid,
        recoveryId,
        expectedFingerprint,
        0
      );
      if (callbackPreError) return callbackPreError;

      writeAttempted = true;
      const claimRes = platform.engine.claimRecoveryItem(account, recoveryId);
      if (!claimRes.ok) {
        return classifyRecoveryError(claimRes.error.code, 0);
      }

      const delivered = claimRes.value.count;
      if (!Number.isSafeInteger(delivered) || delivered < 0) {
        return { status: 'held', delivered: 0 };
      }
      confirmedDelivered = delivered;
      const after = findRecoveryEntry(platform, account, recoveryId);
      if (after?.status === 'BLOCKED') {
        return { status: 'held', delivered };
      }
      if (delivered === 0) {
        if (after && after.status === 'PENDING' && after.count === quotedCount) {
          return { status: 'waiting', delivered: 0 };
        }
        return { status: 'held', delivered: 0 };
      }
      if (delivered < quotedCount || (after && after.status === 'PENDING' && after.count > 0)) {
        return { status: 'partial', delivered };
      }
      if (after && after.status !== 'CLAIMED') {
        return { status: 'held', delivered };
      }
      return { status: 'collected', delivered };
    });
  } catch {
    if (!writeAttempted && !hasValidTellerContext(player, platform, account, valid)) {
      return { status: 'access-lost', delivered: 0 };
    }
    return { status: 'held', delivered: confirmedDelivered };
  }
}

async function collectCargoRecovery(
  player: Player,
  platform: EconomyPlatform,
  account: string,
  valid: () => boolean,
  recoveryId: string,
  quotedCount: number,
  initialFingerprint: string
): Promise<TellerCollectionResult> {
  let expectedFingerprint = initialFingerprint;
  let expectedRemaining = quotedCount;
  let totalDelivered = 0;

  for (let step = 0; step < MAX_CARGO_STEPS; step++) {
    const preError = validateRecoveryForClaim(
      player,
      platform,
      account,
      valid,
      recoveryId,
      expectedFingerprint,
      totalDelivered,
      expectedRemaining
    );
    if (preError) return preError;

    let writeAttempted = false;
    type CargoStepOutcome =
      | { done: true; result: TellerCollectionResult }
      | { done: false; nextFingerprint: string; nextRemaining: number };
    let stepOutcome: CargoStepOutcome;

    try {
      stepOutcome = await changeMenuInventory(player, (): CargoStepOutcome => {
        const callbackPreError = validateRecoveryForClaim(
          player,
          platform,
          account,
          valid,
          recoveryId,
          expectedFingerprint,
          totalDelivered,
          expectedRemaining
        );
        if (callbackPreError) {
          return { done: true, result: callbackPreError };
        }

        writeAttempted = true;
        const claimRes = platform.engine.claimRecoveryItem(account, recoveryId);
        if (!claimRes.ok) {
          return { done: true, result: classifyRecoveryError(claimRes.error.code, totalDelivered) };
        }

        const stepDelivered = claimRes.value.count;
        if (!Number.isSafeInteger(stepDelivered) || stepDelivered < 0) {
          return { done: true, result: { status: 'held', delivered: totalDelivered } };
        }
        totalDelivered += stepDelivered;

        const after = findRecoveryEntry(platform, account, recoveryId);
        if (claimRes.value.blockedRemainder || after?.status === 'BLOCKED') {
          return { done: true, result: { status: 'held', delivered: totalDelivered } };
        }

        if (stepDelivered === 0 && claimRes.value.moreRemaining) {
          if (after && after.status === 'PENDING' && after.count === expectedRemaining) {
            return {
              done: true,
              result: { status: totalDelivered > 0 ? 'partial' : 'waiting', delivered: totalDelivered },
            };
          }
          return { done: true, result: { status: 'held', delivered: totalDelivered } };
        }

        if (!claimRes.value.moreRemaining) {
          if (after && after.status === 'CLAIMED' && after.count === 0) {
            return {
              done: true,
              result: { status: totalDelivered >= quotedCount ? 'collected' : 'partial', delivered: totalDelivered },
            };
          }
          return { done: true, result: { status: 'held', delivered: totalDelivered } };
        }

        if (
          stepDelivered <= 0 ||
          !after ||
          after.status !== 'PENDING' ||
          after.count <= 0 ||
          after.count !== expectedRemaining - stepDelivered
        ) {
          return { done: true, result: { status: 'held', delivered: totalDelivered } };
        }

        return {
          done: false,
          nextFingerprint: recoveryFingerprint(after),
          nextRemaining: after.count,
        };
      });
    } catch {
      if (!writeAttempted && !hasValidTellerContext(player, platform, account, valid)) {
        return { status: 'access-lost', delivered: totalDelivered };
      }
      return { status: 'held', delivered: totalDelivered };
    }

    if (stepOutcome.done) {
      return stepOutcome.result;
    }
    expectedFingerprint = stepOutcome.nextFingerprint;
    expectedRemaining = stepOutcome.nextRemaining;
  }

  return { status: totalDelivered > 0 ? 'partial' : 'waiting', delivered: totalDelivered };
}

function createRecoveryTarget(
  player: Player,
  platform: EconomyPlatform,
  account: string,
  valid: () => boolean,
  entry: QuarantineRecord
): TellerCollectionTarget {
  const recoveryId = entry.recoveryId;
  const quotedCount = entry.count;
  const hasCargo = Boolean(entry.cargo);
  const expectedFingerprint = recoveryFingerprint(entry);
  const label = recoveryLabel(entry);
  const icon = itemIcon(entry.itemPreview.typeId);

  return {
    kind: 'recovery',
    key: `recovery:${recoveryId}`,
    label,
    quantity: quotedCount,
    icon,
    collect: () =>
      hasCargo
        ? collectCargoRecovery(player, platform, account, valid, recoveryId, quotedCount, expectedFingerprint)
        : collectSingleRecovery(player, platform, account, valid, recoveryId, quotedCount, expectedFingerprint),
  };
}

function createRequestTarget(
  player: Player,
  platform: EconomyPlatform,
  account: string,
  valid: () => boolean,
  job: SpecialRequest
): TellerCollectionTarget {
  const requestId = job.id;
  const expectedRevision = job.revision;
  const quotedCount = job.item.count;
  const label = requestLabel(job);
  const icon = itemIcon(job.item.typeId);

  const checkPreconditions = (): TellerCollectionResult | undefined => {
    if (!hasValidTellerContext(player, platform, account, valid)) {
      return { status: 'access-lost', delivered: 0 };
    }
    const requests = platform.requests;
    if (!requests) {
      return { status: 'held', delivered: 0 };
    }
    if (
      platform.engine.isFrozen?.() ||
      !requests.gateway.ready ||
      (platform.services && !platform.services.gateway.ready)
    ) {
      return { status: 'held', delivered: 0 };
    }
    if (!requireBankAccess(player, platform)) {
      return {
        status: platform.engine.isAccountFenced?.(account) ? 'held' : 'access-lost',
        delivered: 0,
      };
    }

    let current: SpecialRequest | undefined;
    try {
      current = requests.all().find((row) => row.id === requestId);
    } catch {
      return { status: 'held', delivered: 0 };
    }
    if (!current || current.poster !== account) {
      return { status: 'stale', delivered: 0 };
    }
    if (current.status === 'HELD' || current.status === 'COLLECTION_INTENT') {
      return { status: 'held', delivered: 0 };
    }
    if (current.status !== 'COMPLETE' || current.revision !== expectedRevision) {
      return { status: 'stale', delivered: 0 };
    }
    return undefined;
  };

  return {
    kind: 'request',
    key: requestId,
    label,
    quantity: quotedCount,
    icon,
    collect: async (): Promise<TellerCollectionResult> => {
      const preError = checkPreconditions();
      if (preError) return preError;

      let writeAttempted = false;
      try {
        return await changeMenuInventory(player, () => {
          const callbackPreError = checkPreconditions();
          if (callbackPreError) return callbackPreError;

          const requests = platform.requests!;
          writeAttempted = true;
          try {
            requests.collect(account, requestId, expectedRevision, Date.now());
          } catch (error) {
            if (
              platform.engine.isFrozen?.() ||
              !requests.gateway.ready ||
              platform.engine.isAccountFenced?.(account)
            ) {
              return { status: 'held', delivered: 0 };
            }

            let after: SpecialRequest | undefined;
            try {
              after = requests.all().find((row) => row.id === requestId);
            } catch {
              return { status: 'held', delivered: 0 };
            }

            if (after?.status === 'HELD' || after?.status === 'COLLECTION_INTENT') {
              return { status: 'held', delivered: 0 };
            }
            if (
              after?.status === 'COMPLETE' &&
              ((error instanceof RequestCustodyError && error.code === 'INSUFFICIENT_ITEM_SPACE') ||
                (error instanceof SpecialRequestError && error.code === 'CUSTODY_NO_EFFECT'))
            ) {
              return { status: 'waiting', delivered: 0 };
            }
            if (
              error instanceof SpecialRequestError &&
              (error.code === 'REQUEST_UNAVAILABLE' ||
                error.code === 'REQUEST_NOT_COLLECTIBLE' ||
                error.code === 'REQUEST_CHANGED_BEFORE_CUSTODY')
            ) {
              return { status: 'stale', delivered: 0 };
            }
            return { status: 'held', delivered: 0 };
          }

          let after: SpecialRequest | undefined;
          try {
            after = requests.all().find((row) => row.id === requestId);
          } catch {
            return { status: 'held', delivered: 0 };
          }
          if (!after || after.status !== 'COLLECTED') {
            return { status: 'held', delivered: 0 };
          }
          return { status: 'collected', delivered: quotedCount };
        });
      } catch {
        if (!writeAttempted && !hasValidTellerContext(player, platform, account, valid)) {
          return { status: 'access-lost', delivered: 0 };
        }
        return { status: 'held', delivered: 0 };
      }
    },
  };
}

/**
 * Lists bank-local collection targets (sale earnings, item recoveries, and
 * fulfilled owned item requests) with by-value quotes and bounded claim closures.
 */
export function listBankCollectionTargets(context: TellerCollectionContext): TellerCollectionTarget[] {
  const { player, platform, account, valid } = context;
  if (!hasSessionAccountMatch(player, platform, account)) {
    return [];
  }

  const targets: TellerCollectionTarget[] = [];

  const balance = platform.engine.getBalance(account);
  if (balance.ok && balance.value.pendingCoins > 0) {
    targets.push(
      createEarningsTarget(
        player,
        platform,
        account,
        valid,
        balance.value.revision,
        balance.value.pendingCoins
      )
    );
  }

  for (const entry of platform.engine.getRecoveryEntries(account)) {
    if (entry.status !== 'PENDING' || entry.count <= 0) continue;
    targets.push(createRecoveryTarget(player, platform, account, valid, entry));
  }

  const requests = platform.requests;
  if (requests) {
    for (const job of requests.all()) {
      if (job.poster !== account || job.status !== 'COMPLETE' || job.item.count <= 0) continue;
      targets.push(createRequestTarget(player, platform, account, valid, job));
    }
  }

  return targets;
}
