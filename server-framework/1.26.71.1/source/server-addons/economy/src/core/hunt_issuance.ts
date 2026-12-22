import type { FinancialDraft } from './financial_gateway.js';

export type HuntIssuanceKind = 'PAID' | 'FREE_RAMPAGE';

export type HuntIssuanceStatus =
  | 'READY'
  | 'INTENT'                   // Persisted pre-native intent
  | 'DELIVERED'                // One witnessed delivery + ack final
  | 'PENDING_INVENTORY_SPACE'  // Preflight zero-delivery proven; awaiting space
  | 'AMBIGUOUS_BLOCKED'        // Uncertain partial write/exception/remainder; blocked from auto-retry
  | 'REVOKED';                 // Revoked on death or episode conclusion

export interface HuntDeliveryWitness {
  readonly slot?: number;
  readonly typeId: string;
  readonly licenseId: string;
  readonly target: string;
  readonly hunter: string;
  readonly episode: number;
  readonly deliveredAt: number;
}

export interface HuntIssuanceRecord {
  readonly issuanceId: string;
  readonly hunter: string;
  readonly target: string;
  readonly episode: number;
  readonly licenseId: string;
  readonly kind: HuntIssuanceKind;
  readonly cost: number;
  readonly status: HuntIssuanceStatus;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly attempts: number;
  readonly failureReason?: string;
  readonly witness?: HuntDeliveryWitness;
}

export const huntIssuanceKey = (hunter: string, target: string, episode: number): string =>
  `combat:issuance:${hunter}:${target}:${episode}`;

export const hunterIssuancesIndexKey = (hunter: string): string =>
  `combat:hunter_issuances:${hunter}`;

export const targetIssuancesIndexKey = (target: string, episode: number): string =>
  `combat:target_issuances:${target}:${episode}`;

interface HunterIssuanceRef {
  readonly target: string;
  readonly episode: number;
}

export function validateHuntIssuance(record: HuntIssuanceRecord): HuntIssuanceRecord {
  if (
    !record ||
    typeof record.issuanceId !== 'string' ||
    !record.issuanceId ||
    typeof record.hunter !== 'string' ||
    !record.hunter ||
    typeof record.target !== 'string' ||
    !record.target ||
    !Number.isSafeInteger(record.episode) ||
    record.episode < 1 ||
    typeof record.licenseId !== 'string' ||
    !record.licenseId ||
    !['PAID', 'FREE_RAMPAGE'].includes(record.kind) ||
    !Number.isSafeInteger(record.cost) ||
    record.cost < 0 ||
    !['READY', 'INTENT', 'DELIVERED', 'PENDING_INVENTORY_SPACE', 'AMBIGUOUS_BLOCKED', 'REVOKED'].includes(record.status) ||
    !Number.isSafeInteger(record.createdAt) ||
    record.createdAt < 0 ||
    !Number.isSafeInteger(record.updatedAt) ||
    record.updatedAt < 0 ||
    !Number.isSafeInteger(record.attempts) ||
    record.attempts < 0
  ) {
    throw new Error('Corrupt hunt issuance record');
  }
  return record;
}

export function createHuntIssuanceIntent(
  draft: FinancialDraft,
  params: {
    readonly hunter: string;
    readonly target: string;
    readonly episode: number;
    readonly licenseId: string;
    readonly kind: HuntIssuanceKind;
    readonly cost: number;
    readonly now: number;
    readonly status?: HuntIssuanceStatus;
    readonly failureReason?: string;
  }
): HuntIssuanceRecord {
  const { hunter, target, episode, licenseId, kind, cost, now, status = 'READY', failureReason } = params;

  if (!hunter || !target || episode < 1 || !licenseId) {
    throw new Error('Invalid hunt issuance parameters');
  }

  const key = huntIssuanceKey(hunter, target, episode);
  const existing = draft.data<HuntIssuanceRecord>(key);

  if (existing) {
    validateHuntIssuance(existing);
    if (existing.status === 'AMBIGUOUS_BLOCKED') {
      throw new Error(`Issuance ${key} is blocked in ambiguous state: ${existing.failureReason ?? 'unresolved incident'}`);
    }
    if (existing.status === 'DELIVERED') {
      return existing;
    }
    if (existing.status === 'READY' || existing.status === 'PENDING_INVENTORY_SPACE' || existing.status === 'INTENT') {
      return existing;
    }
  }

  const issuanceId = `issue_${hunter}_${target}_ep${episode}_${now}`;
  const record: HuntIssuanceRecord = validateHuntIssuance({
    issuanceId,
    hunter,
    target,
    episode,
    licenseId,
    kind,
    cost,
    status,
    createdAt: now,
    updatedAt: now,
    attempts: 0,
    ...(failureReason ? { failureReason } : {}),
  });

  draft.state(key, record);

  // Update hunter index
  const hunterRefs = draft.data<HunterIssuanceRef[]>(hunterIssuancesIndexKey(hunter)) ?? [];
  if (!hunterRefs.some(r => r.target === target && r.episode === episode)) {
    draft.state(hunterIssuancesIndexKey(hunter), [...hunterRefs, { target, episode }]);
  }

  // Update target index
  const targetHunters = draft.data<string[]>(targetIssuancesIndexKey(target, episode)) ?? [];
  if (!targetHunters.includes(hunter)) {
    draft.state(targetIssuancesIndexKey(target, episode), [...targetHunters, hunter]);
  }

  return record;
}

export function witnessHuntDelivery(
  draft: FinancialDraft,
  hunter: string,
  target: string,
  episode: number,
  witness: HuntDeliveryWitness,
  now: number
): HuntIssuanceRecord {
  const key = huntIssuanceKey(hunter, target, episode);
  const existing = draft.data<HuntIssuanceRecord>(key);
  if (!existing) {
    throw new Error(`Cannot witness delivery for missing issuance ${key}`);
  }
  validateHuntIssuance(existing);

  if (existing.status === 'AMBIGUOUS_BLOCKED') {
    throw new Error(`Cannot witness delivery on ambiguous blocked issuance ${key}`);
  }

  if (existing.status !== 'INTENT' || witness.licenseId !== existing.licenseId || witness.hunter !== hunter ||
      witness.target !== target || witness.episode !== episode || witness.typeId !== 'economy:bounty_compass' ||
      !Number.isSafeInteger(witness.deliveredAt) || witness.deliveredAt < existing.createdAt) throw new Error('Unproven or mismatched compass delivery');
  const updated: HuntIssuanceRecord = validateHuntIssuance({
    ...existing,
    status: 'DELIVERED',
    witness,
    attempts: existing.attempts + 1,
    updatedAt: now,
    failureReason: undefined,
  });

  draft.state(key, updated);
  return updated;
}

export function recordHuntSpaceBlocked(
  draft: FinancialDraft,
  hunter: string,
  target: string,
  episode: number,
  now: number,
  reason = 'INVENTORY_FULL'
): HuntIssuanceRecord {
  const key = huntIssuanceKey(hunter, target, episode);
  const existing = draft.data<HuntIssuanceRecord>(key);
  if (!existing) {
    throw new Error(`Cannot record space block on missing issuance ${key}`);
  }
  validateHuntIssuance(existing);

  if (existing.status === 'AMBIGUOUS_BLOCKED') {
    throw new Error(`Cannot downgrade ambiguous blocked issuance ${key} to space blocked`);
  }
  if (existing.status === 'DELIVERED') {
    return existing;
  }

  const updated: HuntIssuanceRecord = validateHuntIssuance({
    ...existing,
    status: 'PENDING_INVENTORY_SPACE',
    failureReason: reason,
    attempts: existing.attempts + 1,
    updatedAt: now,
  });

  draft.state(key, updated);
  return updated;
}

export function recordHuntAmbiguousBlocked(
  draft: FinancialDraft,
  hunter: string,
  target: string,
  episode: number,
  reason: string,
  now: number
): HuntIssuanceRecord {
  const key = huntIssuanceKey(hunter, target, episode);
  const existing = draft.data<HuntIssuanceRecord>(key);

  if (!existing) {
    const issuanceId = `issue_${hunter}_${target}_ep${episode}_ambig_${now}`;
    const record: HuntIssuanceRecord = validateHuntIssuance({
      issuanceId,
      hunter,
      target,
      episode,
      licenseId: `hunt_${hunter}_${target}_ep${episode}_ambig`,
      kind: 'PAID',
      cost: 2,
      status: 'AMBIGUOUS_BLOCKED',
      createdAt: now,
      updatedAt: now,
      attempts: 1,
      failureReason: reason,
    });
    draft.state(key, record);
    return record;
  }

  validateHuntIssuance(existing);

  const updated: HuntIssuanceRecord = validateHuntIssuance({
    ...existing,
    status: 'AMBIGUOUS_BLOCKED',
    failureReason: reason,
    attempts: existing.attempts + 1,
    updatedAt: now,
  });

  draft.state(key, updated);
  return updated;
}

export function revokeHuntIssuance(
  draft: FinancialDraft,
  hunter: string,
  target: string,
  episode: number,
  now: number,
  reason = 'REVOKED'
): HuntIssuanceRecord | undefined {
  const key = huntIssuanceKey(hunter, target, episode);
  const existing = draft.data<HuntIssuanceRecord>(key);
  if (!existing) return undefined;
  validateHuntIssuance(existing);

  const updated: HuntIssuanceRecord = validateHuntIssuance({
    ...existing,
    status: 'REVOKED',
    failureReason: reason,
    updatedAt: now,
  });

  draft.state(key, updated);
  return updated;
}

export function revokeHunterAllIssuances(
  draft: FinancialDraft,
  hunter: string,
  now: number,
  reason = 'HUNTER_DEATH'
): readonly HuntIssuanceRecord[] {
  const refs = draft.data<HunterIssuanceRef[]>(hunterIssuancesIndexKey(hunter)) ?? [];
  const results: HuntIssuanceRecord[] = [];

  for (const ref of refs) {
    const revoked = revokeHuntIssuance(draft, hunter, ref.target, ref.episode, now, reason);
    if (revoked) results.push(revoked);
  }

  draft.removeEmpty(hunterIssuancesIndexKey(hunter));
  return results;
}

export function revokeTargetAllIssuances(
  draft: FinancialDraft,
  target: string,
  episode: number,
  now: number,
  reason = 'TARGET_EPISODE_ENDED'
): readonly HuntIssuanceRecord[] {
  const hunters = draft.data<string[]>(targetIssuancesIndexKey(target, episode)) ?? [];
  const results: HuntIssuanceRecord[] = [];

  for (const hunter of hunters) {
    const revoked = revokeHuntIssuance(draft, hunter, target, episode, now, reason);
    if (revoked) results.push(revoked);

    // Update hunter's index to remove this target/episode
    const hunterRefs = (draft.data<HunterIssuanceRef[]>(hunterIssuancesIndexKey(hunter)) ?? []).filter(
      r => !(r.target === target && r.episode === episode)
    );
    if (hunterRefs.length > 0) {
      draft.state(hunterIssuancesIndexKey(hunter), hunterRefs);
    } else {
      draft.removeEmpty(hunterIssuancesIndexKey(hunter));
    }
  }

  draft.removeEmpty(targetIssuancesIndexKey(target, episode));
  return results;
}

export function getHuntIssuance(
  reader: { read<T>(k: string): T | undefined } | FinancialDraft,
  hunter: string,
  target: string,
  episode: number
): HuntIssuanceRecord | undefined {
  const key = huntIssuanceKey(hunter, target, episode);
  const data = 'read' in reader && typeof (reader as any).read === 'function'
    ? (reader as any).read(key)
    : (reader as FinancialDraft).data(key);
  return data ? validateHuntIssuance(data as HuntIssuanceRecord) : undefined;
}

export function getHunterIssuances(
  reader: { read<T>(k: string): T | undefined } | FinancialDraft,
  hunter: string
): readonly HuntIssuanceRecord[] {
  const indexKey = hunterIssuancesIndexKey(hunter);
  const refs = ('read' in reader && typeof (reader as any).read === 'function'
    ? (reader as any).read(indexKey)
    : (reader as FinancialDraft).data(indexKey)) as HunterIssuanceRef[] | undefined;

  if (!refs || !Array.isArray(refs)) return [];

  const results: HuntIssuanceRecord[] = [];
  for (const ref of refs) {
    const issuance = getHuntIssuance(reader, hunter, ref.target, ref.episode);
    if (issuance) results.push(issuance);
  }
  return results;
}

export function canRetryDelivery(issuance: HuntIssuanceRecord | undefined): boolean {
  if (!issuance) return false;
  if (issuance.status === 'AMBIGUOUS_BLOCKED' || issuance.status === 'DELIVERED' || issuance.status === 'REVOKED') {
    return false;
  }
  return (issuance.status === 'PENDING_INVENTORY_SPACE' || issuance.status === 'READY') && issuance.attempts < 10;
}

export function beginHuntNativeWrite(draft: FinancialDraft,hunter: string,target: string,episode: number,now: number): HuntIssuanceRecord {
  const key=huntIssuanceKey(hunter,target,episode),record=draft.data<HuntIssuanceRecord>(key);
  if (!record || !canRetryDelivery(validateHuntIssuance(record))) throw new Error('Compass write already attempted or blocked');
  const updated={...record,status:'INTENT' as const,updatedAt:now,attempts:record.attempts+1};
  draft.state(key,updated);return updated;
}
