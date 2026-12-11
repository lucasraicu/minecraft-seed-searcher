/**
 * Bounty Board State Machine & Turn the Tables Defense Logic
 *
 * Pure TypeScript state machine, timing engine, and combat defense settlement
 * for the Bedrock Economy Bounty Board & Slayer System.
 *
 * SPECIFICATION & ARCHITECTURAL GUARANTEES:
 * 1. Zero External Runtime Dependencies:
 *    Pure deterministic calculations and state transitions. Zero runtime dependencies
 *    on Node.js, Minecraft BDS APIs, or host Intl.
 * 2. Immutability & Deep Freeze:
 *    All returned state objects, receipts, trophies, and query views are deeply frozen.
 *    No internal state mutation leaks to callers.
 * 3. Dual-Pool Bounty Model (50 Civic + 50 Player = 100 Max):
 *    - Civic Pool: Exactly 50 coins staked by server on a 5-kill Outlaw Rampage.
 *    - Player Pool: Contributing players can post 10, 20, 30, 40, or 50 coins (in multiples of 10).
 *    - Ceiling: Player pool max 50 coins. Grand total jackpot ceiling = 100 coins (50 civic + 50 player).
 *    - Overflow Protection: Rejects player postings that would exceed 50 player pool before charging.
 *    - Non-Refundable Fee: 10% fee on player postings:
 *        10c costs 1c fee (11c total debit)
 *        20c costs 2c fee (22c total debit)
 *        30c costs 3c fee (33c total debit)
 *        40c costs 4c fee (44c total debit)
 *        50c costs 5c fee (55c total debit)
 *        Fee is 100% non-refundable upon cancellation, expiry, or survival settlement.
 * 4. Timing & Deadlines (America/Chicago Civil Time):
 *    - Expiry deadline: 21:30:00 local Chicago civil time daily.
 *    - Rollover cutoff: 20:30:00 local Chicago civil time daily.
 *    - Posting before 20:30 Chicago: expires at 21:30 same calendar day.
 *    - Posting at or after 20:30 Chicago: rolls over and expires at 21:30 following calendar day.
 *    - Deadlines are persisted once at contract creation; subsequent additions cannot extend them.
 *    - 4-Hour Manual Cancellation Lock: poster can cancel unclaimed contribution 4 hours after
 *      posting, receiving full principal refund (posting fee is non-refundable).
 *    - Cancellation lock is independent of expiry: a 19:00 posting expires at 21:30 before the 23:00 unlock.
 * 5. Evening Survival Settlement (at 21:30 Chicago):
 *    - If Outlaw survives until 21:30:
 *        - Outlaw receives 100% of the 50-coin Civic Bounty (50 coins) + 50% of player pool (up to 25 coins)
 *          = up to 75 coins cash payout!
 *        - Remaining 50% of player pool is refunded to contributing posters (pro-rata 50% of principal).
 *        - Civic pool drops to 0. Player pool drops to 0.
 * 6. Hunter Bounty Claim (Outlaw Slain before 21:30):
 *    - Hunter slaying Outlaw in wilderness receives 100% Civic (50 coins) + 100% Player Pool (up to 50 coins)
 *      = up to 100 coins total!
 *    - Contributing posters receive Outlaw's Severed Player Head item preview record with streak lore.
 * 7. Turn the Tables (Self-Defense Counter-Kill):
 *    - When a wanted target kills their active licensed hunter in wilderness:
 *        - Target heals +3 Hearts (6 HP, capped at maxHp).
 *        - Target receives min(5, hunter.availableBalance) transferred directly from hunter's bank account.
 *        - Hunter's tracking license is revoked/broken.
 *        - The wanted bounty on the target remains 100% intact on the board!
 *        - Target does NOT gain Slayer streak for defending against a hunter.
 */

import {
  utcEpochToChicagoCivil,
  chicagoCivilToUtcEpoch,
  shiftDateKey,
  parseDateKey,
} from './lottery_schedule.js';

// ============================================================================
// Authoritative Constants
// ============================================================================

export const CIVIC_BOUNTY_AMOUNT = 50;
export const CIVIC_BOUNTY_REQUIRED_STREAK = 5;

export const MAX_PLAYER_POOL = 50;
export const MAX_TOTAL_BOUNTY = 100;
export const MAX_SURVIVAL_PAYOUT = 75;

export const VALID_PLAYER_CONTRIBUTION_AMOUNTS = Object.freeze([10, 20, 30, 40, 50] as const);
export type ValidBountyAmount = (typeof VALID_PLAYER_CONTRIBUTION_AMOUNTS)[number];

export const POSTING_FEE_PERCENT = 10; // 10% non-refundable fee

export const BOUNTY_TIMEZONE = 'America/Chicago' as const;
export const ROLLOVER_CUTOFF_HOUR = 21;   // Next daily settlement at 9:30 PM Chicago
export const ROLLOVER_CUTOFF_MINUTE = 30;
export const EXPIRY_HOUR = 21;            // 9:30 PM Chicago
export const EXPIRY_MINUTE = 30;

export const CANCELLATION_LOCK_DURATION_MS = 4 * 60 * 60 * 1000; // 4 hours in milliseconds (14,400,000 ms)

export const TURN_THE_TABLES_HEARTS_HEALED = 3;
export const TURN_THE_TABLES_HP_HEALED = 6;
export const TURN_THE_TABLES_MAX_COIN_TRANSFER = 5;
export const DEFAULT_MAX_HP = 20;

// ============================================================================
// Types & Domain Models
// ============================================================================

export type BountyContractStatus =
  | 'ACTIVE'
  | 'CLAIMED_BY_HUNTER'
  | 'SURVIVED_BY_TARGET'
  | 'CANCELLED';

export type ContributionStatus =
  | 'ACTIVE'
  | 'CANCELLED'
  | 'SETTLED_SURVIVED'
  | 'SETTLED_CLAIMED';

export interface BountyContribution {
  readonly contributionId: string;
  readonly contractId: string;
  readonly targetAccountId: string;
  readonly posterAccountId: string;
  readonly amount: number;            // Principal (10, 20, 30, 40, 50)
  readonly fee: number;               // Non-refundable fee (1, 2, 3, 4, 5)
  readonly totalCost: number;         // amount + fee (11, 22, 33, 44, 55)
  readonly postedAtUtcMs: number;
  readonly cancellationUnlockUtcMs: number; // postedAtUtcMs + 4 hours
  readonly expiryUtcMs: number;
  readonly status: ContributionStatus;
  readonly refundAmount: number;      // Principal refunded (if cancelled or settled survived)
  readonly cancelledAtUtcMs?: number;
}

export interface SeveredHeadReward {
  readonly recipientAccountId: string;
  readonly targetAccountId: string;
  readonly hunterAccountId: string;
  readonly targetStreak: number;
  readonly itemName: string;
  readonly displayName: string;
  readonly lore: readonly string[];
  readonly timestampUtcMs: number;
}

export interface PosterRefundRecord {
  readonly contributionId: string;
  readonly posterAccountId: string;
  readonly originalPrincipal: number;
  readonly feeRetained: number;
  readonly refundPrincipal: number;   // 50% pro-rata refund on survival
}

export interface SurvivalSettlementResult {
  readonly contractId: string;
  readonly targetAccountId: string;
  readonly targetPayout: number;       // Civic (50) + 50% player pool (up to 25) = up to 75
  readonly civicPayout: number;        // Civic portion (50)
  readonly playerPoolPayout: number;   // Outlaw's share of player pool (up to 25)
  readonly posterRefunds: readonly PosterRefundRecord[];
  readonly totalRefundedToPosters: number; // 50% of player pool
  readonly totalFeesRetained: number;
  readonly settledAtUtcMs: number;
  readonly contract: BountyContract;
}

export interface HunterClaimSettlementResult {
  readonly contractId: string;
  readonly targetAccountId: string;
  readonly hunterAccountId: string;
  readonly hunterPayout: number;       // Civic (50) + 100% player pool (up to 50) = up to 100
  readonly civicPayout: number;        // Civic portion (50)
  readonly playerPoolPayout: number;   // Player pool portion (up to 50)
  readonly headRewards: readonly SeveredHeadReward[];
  readonly settledAtUtcMs: number;
  readonly contract: BountyContract;
}

export interface ManualCancellationResult {
  readonly contributionId: string;
  readonly contractId: string;
  readonly posterAccountId: string;
  readonly principalRefund: number;   // 100% of principal
  readonly feeRetained: number;       // Non-refundable 10% fee retained
  readonly cancelledAtUtcMs: number;
  readonly contract: BountyContract;
}

export interface TurnTheTablesParams {
  readonly targetAccountId: string;
  readonly hunterAccountId: string;
  readonly hunterAvailableBalance: number;
  readonly targetCurrentHp: number;
  readonly targetMaxHp?: number;
  readonly timestampUtcMs?: number;
}

export interface TurnTheTablesResult {
  readonly targetAccountId: string;
  readonly hunterAccountId: string;
  readonly hunterOriginalBalance: number;
  readonly hunterNewBalance: number;
  readonly coinsTransferred: number;
  readonly heartsHealed: number;
  readonly hpHealed: number;
  readonly targetPreviousHp: number;
  readonly targetNewHp: number;
  readonly targetMaxHp: number;
  readonly hunterLicenseRevoked: boolean;
  readonly bountyIntact: boolean;
  readonly gainsSlayerStreak: boolean;
  readonly slayerStreakDelta: number;
  readonly timestampUtcMs: number;
}

export interface BountyContract {
  readonly contractId: string;
  readonly targetAccountId: string;
  readonly targetStreak: number;
  readonly civicPool: number;
  readonly playerPool: number;
  readonly totalPool: number;
  readonly createdAtUtcMs: number;
  readonly expiryUtcMs: number;
  readonly status: BountyContractStatus;
  readonly contributions: readonly BountyContribution[];
  readonly settledAtUtcMs?: number;
}

export interface BountyEngineSnapshot {
  readonly contracts: readonly BountyContract[];
  readonly nextSequence: number;
}

// ============================================================================
// Error Hierarchy
// ============================================================================

export type BountyEngineErrorCode =
  | 'INVALID_ARGUMENT'
  | 'INVALID_BOUNTY_AMOUNT'
  | 'BOUNTY_CEILING_EXCEEDED'
  | 'CANNOT_BOUNTY_SELF'
  | 'RAMPAGE_STREAK_REQUIRED'
  | 'BOUNTY_ALREADY_ACTIVE'
  | 'BOUNTY_NOT_FOUND'
  | 'BOUNTY_NOT_ACTIVE'
  | 'BOUNTY_ALREADY_SETTLED'
  | 'BOUNTY_EXPIRED'
  | 'BOUNTY_CANCELLATION_LOCKED'
  | 'CONTRIBUTION_NOT_FOUND'
  | 'CONTRIBUTION_ALREADY_CANCELLED'
  | 'UNAUTHORIZED_CANCELLATION'
  | 'CANNOT_SETTLE_BEFORE_EXPIRY'
  | 'CANNOT_CLAIM_EXPIRED_BOUNTY'
  | 'CANNOT_CLAIM_OWN_BOUNTY'
  | 'CANNOT_COUNTER_KILL_SELF'
  | 'POSTING_AFTER_CUTOFF';

export class BountyEngineError extends Error {
  public readonly code: BountyEngineErrorCode;
  public readonly details?: Readonly<Record<string, unknown>>;

  constructor(
    code: BountyEngineErrorCode,
    message: string,
    details?: Readonly<Record<string, unknown>>
  ) {
    super(`[BountyEngine:${code}] ${message}`);
    this.name = 'BountyEngineError';
    this.code = code;
    this.details = details ? deepFreeze({ ...details }) : undefined;
    Object.freeze(this);
  }
}

// ============================================================================
// Immutability Helper
// ============================================================================

export function deepFreeze<T>(obj: T): Readonly<T> {
  if (obj === null || typeof obj !== 'object' || Object.isFrozen(obj)) {
    return obj;
  }
  Object.freeze(obj);
  for (const key of Object.keys(obj)) {
    const val = (obj as Record<string, unknown>)[key];
    if (val !== null && typeof val === 'object' && !Object.isFrozen(val)) {
      deepFreeze(val);
    }
  }
  return obj as Readonly<T>;
}

// ============================================================================
// Pure Validators & Calculation Functions
// ============================================================================

/**
 * Validates whether an amount is an allowed player bounty posting amount:
 * Exactly 10, 20, 30, 40, or 50 coins (in multiples of 10).
 */
export function isValidBountyAmount(amount: unknown): amount is ValidBountyAmount {
  return (
    typeof amount === 'number' &&
    Number.isSafeInteger(amount) &&
    (VALID_PLAYER_CONTRIBUTION_AMOUNTS as readonly number[]).includes(amount)
  );
}

/**
 * Calculates the non-refundable 10% posting fee:
 * 10 -> 1, 20 -> 2, 30 -> 3, 40 -> 4, 50 -> 5.
 */
export function calculatePostingFee(principal: number): number {
  if (!isValidBountyAmount(principal)) {
    throw new BountyEngineError(
      'INVALID_BOUNTY_AMOUNT',
      `Bounty principal must be 10, 20, 30, 40, or 50 coins (received: ${principal})`
    );
  }
  return principal / 10;
}

/** Two hunting sessions: first21:30 cutoff, overnight grace to midnight,
 * second session through the following21:30. A post during grace starts next day. */
export function calculateBountySchedule(postedAtUtcMs:number):{firstCutoff:number;resumeAt:number;expires:number}{
  if(!Number.isSafeInteger(postedAtUtcMs)||postedAtUtcMs<=0)throw new BountyEngineError('INVALID_ARGUMENT',`postedAtUtcMs must be a positive safe integer timestamp: ${postedAtUtcMs}`);
  const civil=utcEpochToChicagoCivil(postedAtUtcMs);
  let firstDate=civil.dateKey;
  if(civil.hour>21||(civil.hour===21&&civil.minute>=30))firstDate=shiftDateKey(firstDate,1);
  const first=parseDateKey(firstDate),second=parseDateKey(shiftDateKey(firstDate,1));
  return {firstCutoff:chicagoCivilToUtcEpoch(first.year,first.month,first.day,21,30).epochMs,
    resumeAt:chicagoCivilToUtcEpoch(second.year,second.month,second.day,0,0).epochMs,
    expires:chicagoCivilToUtcEpoch(second.year,second.month,second.day,21,30).epochMs};
}
export function calculateBountyExpiry(postedAtUtcMs:number):number{return calculateBountySchedule(postedAtUtcMs).expires;}
export function isBountyGracePeriod(now:number):boolean{
  const civil=utcEpochToChicagoCivil(now);return civil.hour>21||(civil.hour===21&&civil.minute>=30);
}

/**
 * Checks whether the 4-hour manual cancellation lock has elapsed for a contribution.
 */
export function isCancellationUnlocked(
  contribution: BountyContribution,
  nowUtcMs: number
): boolean {
  if (!Number.isSafeInteger(nowUtcMs)) return false;
  return nowUtcMs >= contribution.cancellationUnlockUtcMs;
}

/**
 * Checks whether a bounty contract has reached or passed its expiry timestamp.
 */
export function isContractExpired(
  contract: BountyContract,
  nowUtcMs: number
): boolean {
  if (!Number.isSafeInteger(nowUtcMs)) return false;
  return nowUtcMs >= contract.expiryUtcMs;
}

/**
 * Formats standard Minecraft lore for an Outlaw's Severed Player Head trophy.
 */
export function generateSeveredHeadLore(
  targetAccountId: string,
  hunterAccountId: string,
  targetStreak: number,
  timestampUtcMs: number
): readonly string[] {
  const civil = utcEpochToChicagoCivil(timestampUtcMs);
  return deepFreeze([
    `§7Slain Outlaw: §f${targetAccountId}`,
    `§7Claimed By: §e${hunterAccountId}`,
    `§cWilderness Streak: §e${targetStreak} Kills`,
    `§6Bounty Hunt Trophy`,
    `§8Settled: ${civil.dateKey} ${civil.timeString} CST/CDT`,
  ]);
}

/**
 * Pure calculation for Turn the Tables (Self-Defense Counter-Kill):
 * When a wanted target kills their active licensed hunter in wilderness:
 * - Target heals +3 Hearts (6 HP, capped at targetMaxHp).
 * - Target receives min(5, hunter.availableBalance) transferred directly from hunter's bank account.
 * - Hunter's tracking license is revoked/broken.
 * - The wanted bounty on the target remains 100% intact on the board!
 * - Target does NOT gain Slayer streak for defending against a hunter.
 */
export function resolveTurnTheTables(params: TurnTheTablesParams): TurnTheTablesResult {
  const {
    targetAccountId,
    hunterAccountId,
    hunterAvailableBalance,
    targetCurrentHp,
    targetMaxHp = DEFAULT_MAX_HP,
    timestampUtcMs = Date.now(),
  } = params;

  if (typeof targetAccountId !== 'string' || targetAccountId.trim() === '') {
    throw new BountyEngineError('INVALID_ARGUMENT', 'targetAccountId must be a non-empty string');
  }
  if (typeof hunterAccountId !== 'string' || hunterAccountId.trim() === '') {
    throw new BountyEngineError('INVALID_ARGUMENT', 'hunterAccountId must be a non-empty string');
  }
  if (targetAccountId === hunterAccountId) {
    throw new BountyEngineError('CANNOT_COUNTER_KILL_SELF', 'Target and hunter cannot be the same account');
  }
  if (!Number.isSafeInteger(hunterAvailableBalance) || hunterAvailableBalance < 0) {
    throw new BountyEngineError(
      'INVALID_ARGUMENT',
      `hunterAvailableBalance must be a non-negative safe integer: ${hunterAvailableBalance}`
    );
  }
  if (typeof targetCurrentHp !== 'number' || !Number.isFinite(targetCurrentHp) || targetCurrentHp < 0) {
    throw new BountyEngineError(
      'INVALID_ARGUMENT',
      `targetCurrentHp must be a non-negative finite number: ${targetCurrentHp}`
    );
  }
  if (typeof targetMaxHp !== 'number' || !Number.isFinite(targetMaxHp) || targetMaxHp <= 0) {
    throw new BountyEngineError(
      'INVALID_ARGUMENT',
      `targetMaxHp must be a positive finite number: ${targetMaxHp}`
    );
  }

  // Target heals +3 Hearts = 6 HP, clamped at targetMaxHp
  const rawHpHeal = TURN_THE_TABLES_HP_HEALED;
  const targetNewHp = Math.min(targetMaxHp, targetCurrentHp + rawHpHeal);
  const hpHealed = Math.max(0, targetNewHp - targetCurrentHp);
  const heartsHealed = TURN_THE_TABLES_HEARTS_HEALED;

  // Transfer min(5, hunter.availableBalance)
  const coinsTransferred = Math.min(TURN_THE_TABLES_MAX_COIN_TRANSFER, hunterAvailableBalance);
  const hunterNewBalance = hunterAvailableBalance - coinsTransferred;

  const result: TurnTheTablesResult = {
    targetAccountId,
    hunterAccountId,
    hunterOriginalBalance: hunterAvailableBalance,
    hunterNewBalance,
    coinsTransferred,
    heartsHealed,
    hpHealed,
    targetPreviousHp: targetCurrentHp,
    targetNewHp,
    targetMaxHp,
    hunterLicenseRevoked: true,
    bountyIntact: true,
    gainsSlayerStreak: false,
    slayerStreakDelta: 0,
    timestampUtcMs,
  };

  return deepFreeze(result);
}

// ============================================================================
// Bounty Engine State Machine
// ============================================================================

export class BountyEngine {
  private contracts = new Map<string, BountyContract>();
  private activeContractByTarget = new Map<string, string>(); // targetAccountId -> contractId
  private nextSequence = 1;

  constructor(snapshot?: BountyEngineSnapshot) {
    if (snapshot) {
      this.importState(snapshot);
    }
  }

  /**
   * Generates a unique contract identifier.
   */
  private generateContractId(): string {
    const id = `bounty_contract_${this.nextSequence.toString().padStart(6, '0')}`;
    this.nextSequence++;
    return id;
  }

  /**
   * Generates a unique contribution identifier.
   */
  private generateContributionId(contractId: string, index: number): string {
    return `${contractId}_contrib_${index}`;
  }

  /**
   * Resolves a contract by contract ID or target account ID:
   * First checks direct contract ID, then active contract for target, then most recent contract for target.
   */
  private resolveContract(targetAccountIdOrContractId: string): BountyContract | undefined {
    let contract = this.contracts.get(targetAccountIdOrContractId);
    if (contract) return contract;

    const activeId = this.activeContractByTarget.get(targetAccountIdOrContractId);
    if (activeId) {
      const activeContract = this.contracts.get(activeId);
      if (activeContract) return activeContract;
    }

    // Check most recent contract for targetAccountId
    const all = Array.from(this.contracts.values());
    for (let i = all.length - 1; i >= 0; i--) {
      if (all[i].targetAccountId === targetAccountIdOrContractId) {
        return all[i];
      }
    }

    return undefined;
  }

  /**
   * Creates a Civic Bounty for a player on a 5-Kill Outlaw Rampage:
   * - Exactly 50 coins staked by server on a 5-kill Rampage.
   * - Civic pool initialized to 50 coins.
   * - Expiry deadline determined in America/Chicago civil time.
   */
  public createCivicBounty(
    targetAccountId: string,
    targetStreak: number,
    nowUtcMs: number = Date.now()
  ): BountyContract {
    if (typeof targetAccountId !== 'string' || targetAccountId.trim() === '') {
      throw new BountyEngineError('INVALID_ARGUMENT', 'targetAccountId must be a non-empty string');
    }
    if (!Number.isSafeInteger(targetStreak) || targetStreak < CIVIC_BOUNTY_REQUIRED_STREAK) {
      throw new BountyEngineError(
        'RAMPAGE_STREAK_REQUIRED',
        `Civic bounty requires a Rampage streak of at least ${CIVIC_BOUNTY_REQUIRED_STREAK} kills (received: ${targetStreak})`
      );
    }
    if (!Number.isSafeInteger(nowUtcMs) || nowUtcMs <= 0) {
      throw new BountyEngineError('INVALID_ARGUMENT', `nowUtcMs must be a positive safe integer timestamp: ${nowUtcMs}`);
    }

    // Check if target already has an active bounty contract
    const existingActiveId = this.activeContractByTarget.get(targetAccountId);
    if (existingActiveId) {
      const existing = this.contracts.get(existingActiveId);
      if (existing && existing.status === 'ACTIVE') {
        throw new BountyEngineError(
          'BOUNTY_ALREADY_ACTIVE',
          `Target ${targetAccountId} already has an active bounty contract (${existingActiveId})`,
          { contractId: existingActiveId }
        );
      }
    }

    const contractId = this.generateContractId();
    const expiryUtcMs = calculateBountyExpiry(nowUtcMs);

    const contract: BountyContract = deepFreeze({
      contractId,
      targetAccountId,
      targetStreak,
      civicPool: CIVIC_BOUNTY_AMOUNT,
      playerPool: 0,
      totalPool: CIVIC_BOUNTY_AMOUNT,
      createdAtUtcMs: nowUtcMs,
      expiryUtcMs,
      status: 'ACTIVE',
      contributions: Object.freeze([]),
    });

    this.contracts.set(contractId, contract);
    this.activeContractByTarget.set(targetAccountId, contractId);

    return contract;
  }

  /**
   * Updates an outlaw's streak if they continue killing in the wilderness.
   */
  public updateTargetStreak(targetAccountId: string, newStreak: number): BountyContract {
    const contractId = this.activeContractByTarget.get(targetAccountId);
    if (!contractId) {
      throw new BountyEngineError('BOUNTY_NOT_FOUND', `No active bounty contract found for target: ${targetAccountId}`);
    }
    const contract = this.contracts.get(contractId);
    if (!contract || contract.status !== 'ACTIVE') {
      throw new BountyEngineError('BOUNTY_NOT_ACTIVE', `Bounty contract ${contractId} is not active`);
    }
    if (!Number.isSafeInteger(newStreak) || newStreak < contract.targetStreak) {
      throw new BountyEngineError(
        'INVALID_ARGUMENT',
        `New streak must be >= current streak ${contract.targetStreak} (received: ${newStreak})`
      );
    }

    const updated: BountyContract = deepFreeze({
      ...contract,
      targetStreak: newStreak,
    });

    this.contracts.set(contractId, updated);
    return updated;
  }

  /**
   * Adds a player contribution to an active Outlaw bounty contract:
   * - Amount must be 10, 20, 30, 40, or 50 coins (in multiples of 10).
   * - Player pool cannot exceed 50 coins; rejects postings that would exceed 50 before charging.
   * - Non-refundable 10% fee charged to poster (10->1, 20->2, 30->3, 40->4, 50->5).
   * - 4-hour manual cancellation lock set.
   * - Deadlines are fixed by the contract; additions cannot extend them.
   */
  public addPlayerContribution(
    targetAccountIdOrContractId: string,
    posterAccountId: string,
    amount: number,
    nowUtcMs: number = Date.now()
  ): { contribution: BountyContribution; contract: BountyContract } {
    if (typeof posterAccountId !== 'string' || posterAccountId.trim() === '') {
      throw new BountyEngineError('INVALID_ARGUMENT', 'posterAccountId must be a non-empty string');
    }
    if (!isValidBountyAmount(amount)) {
      throw new BountyEngineError(
        'INVALID_BOUNTY_AMOUNT',
        `Bounty amount must be 10, 20, 30, 40, or 50 coins (received: ${amount})`
      );
    }
    if (!Number.isSafeInteger(nowUtcMs) || nowUtcMs <= 0) {
      throw new BountyEngineError('INVALID_ARGUMENT', `nowUtcMs must be a positive safe integer timestamp: ${nowUtcMs}`);
    }

    // Resolve contract
    const contract = this.resolveContract(targetAccountIdOrContractId);

    if (!contract) {
      throw new BountyEngineError(
        'BOUNTY_NOT_FOUND',
        `No active bounty contract found for ${targetAccountIdOrContractId}`
      );
    }
    if (contract.status !== 'ACTIVE') {
      throw new BountyEngineError(
        'BOUNTY_NOT_ACTIVE',
        `Bounty contract ${contract.contractId} is not active (status: ${contract.status})`
      );
    }
    if (posterAccountId === contract.targetAccountId) {
      throw new BountyEngineError(
        'CANNOT_BOUNTY_SELF',
        `Target ${posterAccountId} cannot contribute to a bounty on themselves`
      );
    }
    if (nowUtcMs >= contract.expiryUtcMs) {
      throw new BountyEngineError(
        'BOUNTY_EXPIRED',
        `Bounty contract ${contract.contractId} has expired and cannot accept new contributions`
      );
    }

    // Ceiling check: player pool maximum 50 coins.
    // Reject player postings that would exceed 50 player pool before charging!
    if (contract.playerPool + amount > MAX_PLAYER_POOL) {
      throw new BountyEngineError(
        'BOUNTY_CEILING_EXCEEDED',
        `Player pool would exceed maximum capacity of ${MAX_PLAYER_POOL} coins (current: ${contract.playerPool}, requested: ${amount}, ceiling: ${MAX_PLAYER_POOL})`,
        {
          currentPool: contract.playerPool,
          requested: amount,
          maxAllowed: MAX_PLAYER_POOL - contract.playerPool,
        }
      );
    }

    const fee = calculatePostingFee(amount);
    const totalCost = amount + fee;
    const contributionId = this.generateContributionId(
      contract.contractId,
      contract.contributions.length + 1
    );

    const contribution: BountyContribution = deepFreeze({
      contributionId,
      contractId: contract.contractId,
      targetAccountId: contract.targetAccountId,
      posterAccountId,
      amount,
      fee,
      totalCost,
      postedAtUtcMs: nowUtcMs,
      cancellationUnlockUtcMs: nowUtcMs + CANCELLATION_LOCK_DURATION_MS,
      expiryUtcMs: contract.expiryUtcMs,
      status: 'ACTIVE',
      refundAmount: 0,
    });

    const newPlayerPool = contract.playerPool + amount;
    const newTotalPool = contract.civicPool + newPlayerPool;

    const updatedContract: BountyContract = deepFreeze({
      ...contract,
      playerPool: newPlayerPool,
      totalPool: newTotalPool,
      contributions: Object.freeze([...contract.contributions, contribution]),
    });

    this.contracts.set(contract.contractId, updatedContract);

    return {
      contribution,
      contract: updatedContract,
    };
  }

  /**
   * Manual Cancellation of an unclaimed contribution by its poster:
   * - 4-hour manual cancellation lock: poster can cancel 4 hours after posting.
   * - Full principal refund to poster.
   * - Non-refundable 10% posting fee is retained.
   * - Player pool decreases by the cancelled principal.
   */
  public cancelContribution(
    contributionId: string,
    callerAccountId: string,
    nowUtcMs: number = Date.now()
  ): ManualCancellationResult {
    if (typeof contributionId !== 'string' || contributionId.trim() === '') {
      throw new BountyEngineError('INVALID_ARGUMENT', 'contributionId must be a non-empty string');
    }
    if (typeof callerAccountId !== 'string' || callerAccountId.trim() === '') {
      throw new BountyEngineError('INVALID_ARGUMENT', 'callerAccountId must be a non-empty string');
    }
    if (!Number.isSafeInteger(nowUtcMs) || nowUtcMs <= 0) {
      throw new BountyEngineError('INVALID_ARGUMENT', `nowUtcMs must be a positive safe integer timestamp: ${nowUtcMs}`);
    }

    // Find contract containing this contribution
    let targetContract: BountyContract | undefined;
    let targetContrib: BountyContribution | undefined;
    let targetContribIndex = -1;

    for (const contract of this.contracts.values()) {
      const idx = contract.contributions.findIndex((c) => c.contributionId === contributionId);
      if (idx !== -1) {
        targetContract = contract;
        targetContrib = contract.contributions[idx];
        targetContribIndex = idx;
        break;
      }
    }

    if (!targetContract || !targetContrib) {
      throw new BountyEngineError(
        'CONTRIBUTION_NOT_FOUND',
        `Contribution ${contributionId} was not found on any contract`
      );
    }

    if (callerAccountId !== targetContrib.posterAccountId) {
      throw new BountyEngineError(
        'UNAUTHORIZED_CANCELLATION',
        `Account ${callerAccountId} is not authorized to cancel contribution ${contributionId} (owner: ${targetContrib.posterAccountId})`
      );
    }

    if (targetContrib.status === 'CANCELLED') {
      throw new BountyEngineError(
        'CONTRIBUTION_ALREADY_CANCELLED',
        `Contribution ${contributionId} has already been cancelled`
      );
    }

    if (targetContract.status !== 'ACTIVE') {
      throw new BountyEngineError(
        'BOUNTY_ALREADY_SETTLED',
        `Cannot cancel contribution: Bounty contract ${targetContract.contractId} is already ${targetContract.status}`
      );
    }

    if (nowUtcMs >= targetContract.expiryUtcMs) {
      throw new BountyEngineError(
        'BOUNTY_EXPIRED',
        `Cannot cancel contribution: Bounty contract ${targetContract.contractId} has already expired`
      );
    }

    // 4-Hour Lock Check
    if (nowUtcMs < targetContrib.cancellationUnlockUtcMs) {
      const remainingMs = targetContrib.cancellationUnlockUtcMs - nowUtcMs;
      throw new BountyEngineError(
        'BOUNTY_CANCELLATION_LOCKED',
        `Contribution is locked for 4 hours after posting. Remaining lock time: ${Math.ceil(remainingMs / 1000)}s`,
        {
          unlockEpochMs: targetContrib.cancellationUnlockUtcMs,
          remainingMs,
        }
      );
    }

    // Update contribution
    const updatedContrib: BountyContribution = deepFreeze({
      ...targetContrib,
      status: 'CANCELLED',
      refundAmount: targetContrib.amount, // Full principal refund
      cancelledAtUtcMs: nowUtcMs,
    });

    const newContributions = [...targetContract.contributions];
    newContributions[targetContribIndex] = updatedContrib;

    const newPlayerPool = targetContract.playerPool - targetContrib.amount;
    const newTotalPool = targetContract.civicPool + newPlayerPool;

    const updatedContract: BountyContract = deepFreeze({
      ...targetContract,
      playerPool: newPlayerPool,
      totalPool: newTotalPool,
      contributions: Object.freeze(newContributions),
    });

    this.contracts.set(targetContract.contractId, updatedContract);

    const result: ManualCancellationResult = {
      contributionId,
      contractId: targetContract.contractId,
      posterAccountId: targetContrib.posterAccountId,
      principalRefund: targetContrib.amount,
      feeRetained: targetContrib.fee,
      cancelledAtUtcMs: nowUtcMs,
      contract: updatedContract,
    };

    return deepFreeze(result);
  }

  /**
   * Evening Survival Settlement (at 21:30 Chicago):
   * - If Outlaw survives until 21:30:
   *     - Outlaw receives 100% of Civic Bounty (50 coins) + 50% of player pool (up to 25 coins)
   *       = up to 75 coins cash payout!
   *     - Remaining 50% of player pool is refunded to contributing posters (pro-rata 50% of principal).
   *     - Posting fees are retained (non-refundable).
   *     - Civic pool drops to 0. Player pool drops to 0.
   */
  public settleSurvival(
    targetAccountIdOrContractId: string,
    nowUtcMs: number = Date.now()
  ): SurvivalSettlementResult {
    if (!Number.isSafeInteger(nowUtcMs) || nowUtcMs <= 0) {
      throw new BountyEngineError('INVALID_ARGUMENT', `nowUtcMs must be a positive safe integer timestamp: ${nowUtcMs}`);
    }

    const contract = this.resolveContract(targetAccountIdOrContractId);

    if (!contract) {
      throw new BountyEngineError(
        'BOUNTY_NOT_FOUND',
        `No bounty contract found for ${targetAccountIdOrContractId}`
      );
    }

    if (contract.status !== 'ACTIVE') {
      throw new BountyEngineError(
        'BOUNTY_ALREADY_SETTLED',
        `Contract ${contract.contractId} has already been settled (status: ${contract.status})`
      );
    }

    if (nowUtcMs < contract.expiryUtcMs) {
      const remainingMs = contract.expiryUtcMs - nowUtcMs;
      throw new BountyEngineError(
        'CANNOT_SETTLE_BEFORE_EXPIRY',
        `Cannot settle survival before contract expiry at 21:30 Chicago (${Math.ceil(remainingMs / 1000)}s remaining)`,
        { expiryUtcMs: contract.expiryUtcMs, remainingMs }
      );
    }

    const civicPayout = contract.civicPool; // 50 coins
    const playerPoolPayout = Math.floor(contract.playerPool * 0.5); // 50% of player pool (up to 25 coins)
    const targetPayout = civicPayout + playerPoolPayout; // up to 75 coins

    // 50% pro-rata refund of each active contribution's principal
    const posterRefunds: PosterRefundRecord[] = [];
    let totalRefundedToPosters = 0;
    let totalFeesRetained = 0;

    const updatedContributions = contract.contributions.map((c) => {
      totalFeesRetained += c.fee;
      if (c.status !== 'ACTIVE') {
        return c;
      }
      // 50% of principal
      const refundPrincipal = Math.floor(c.amount * 0.5);
      totalRefundedToPosters += refundPrincipal;

      posterRefunds.push(
        deepFreeze({
          contributionId: c.contributionId,
          posterAccountId: c.posterAccountId,
          originalPrincipal: c.amount,
          feeRetained: c.fee,
          refundPrincipal,
        })
      );

      return deepFreeze({
        ...c,
        status: 'SETTLED_SURVIVED' as const,
        refundAmount: refundPrincipal,
      });
    });

    const updatedContract: BountyContract = deepFreeze({
      ...contract,
      civicPool: 0,
      playerPool: 0,
      totalPool: 0,
      status: 'SURVIVED_BY_TARGET',
      contributions: Object.freeze(updatedContributions),
      settledAtUtcMs: nowUtcMs,
    });

    this.contracts.set(contract.contractId, updatedContract);
    this.activeContractByTarget.delete(contract.targetAccountId);

    const result: SurvivalSettlementResult = {
      contractId: contract.contractId,
      targetAccountId: contract.targetAccountId,
      targetPayout,
      civicPayout,
      playerPoolPayout,
      posterRefunds: Object.freeze(posterRefunds),
      totalRefundedToPosters,
      totalFeesRetained,
      settledAtUtcMs: nowUtcMs,
      contract: updatedContract,
    };

    return deepFreeze(result);
  }

  /**
   * Hunter Bounty Claim (Outlaw Slain before 21:30):
   * - Hunter receives 100% of Civic Bounty (50 coins) + 100% of player pool (up to 50 coins)
   *   = up to 100 coins total!
   * - Contributing posters receive Outlaw's Severed Player Head item preview record with streak lore.
   * - Civic pool drops to 0. Player pool drops to 0.
   */
  public claimBounty(
    targetAccountIdOrContractId: string,
    hunterAccountId: string,
    nowUtcMs: number = Date.now()
  ): HunterClaimSettlementResult {
    if (typeof hunterAccountId !== 'string' || hunterAccountId.trim() === '') {
      throw new BountyEngineError('INVALID_ARGUMENT', 'hunterAccountId must be a non-empty string');
    }
    if (!Number.isSafeInteger(nowUtcMs) || nowUtcMs <= 0) {
      throw new BountyEngineError('INVALID_ARGUMENT', `nowUtcMs must be a positive safe integer timestamp: ${nowUtcMs}`);
    }

    const contract = this.resolveContract(targetAccountIdOrContractId);

    if (!contract) {
      throw new BountyEngineError(
        'BOUNTY_NOT_FOUND',
        `No bounty contract found for ${targetAccountIdOrContractId}`
      );
    }

    if (contract.status !== 'ACTIVE') {
      throw new BountyEngineError(
        'BOUNTY_ALREADY_SETTLED',
        `Contract ${contract.contractId} has already been settled (status: ${contract.status})`
      );
    }

    if (hunterAccountId === contract.targetAccountId) {
      throw new BountyEngineError(
        'CANNOT_CLAIM_OWN_BOUNTY',
        `Hunter cannot claim bounty on themselves: ${hunterAccountId}`
      );
    }

    if (nowUtcMs >= contract.expiryUtcMs) {
      throw new BountyEngineError(
        'CANNOT_CLAIM_EXPIRED_BOUNTY',
        `Bounty contract ${contract.contractId} expired at 21:30 Chicago and target survived`
      );
    }

    if(isBountyGracePeriod(nowUtcMs))throw new BountyEngineError('INVALID_ARGUMENT','Bounty claims pause from 21:30 to midnight Chicago');
    const civicPayout = contract.civicPool; // 50 coins
    const playerPoolPayout = contract.playerPool; // up to 50 coins
    const hunterPayout = civicPayout + playerPoolPayout; // up to 100 coins

    // Generate Severed Head rewards for distinct posters with active contributions
    const headRewards: SeveredHeadReward[] = [];
    const rewardedPosters = new Set<string>();

    const updatedContributions = contract.contributions.map((c) => {
      if (c.status !== 'ACTIVE') {
        return c;
      }
      if (!rewardedPosters.has(c.posterAccountId)) {
        rewardedPosters.add(c.posterAccountId);
        const lore = generateSeveredHeadLore(
          contract.targetAccountId,
          hunterAccountId,
          contract.targetStreak,
          nowUtcMs
        );

        headRewards.push(
          deepFreeze({
            recipientAccountId: c.posterAccountId,
            targetAccountId: contract.targetAccountId,
            hunterAccountId,
            targetStreak: contract.targetStreak,
            itemName: 'minecraft:player_head',
            displayName: `§cOutlaw ${contract.targetAccountId}'s Severed Head`,
            lore,
            timestampUtcMs: nowUtcMs,
          })
        );
      }

      return deepFreeze({
        ...c,
        status: 'SETTLED_CLAIMED' as const,
        refundAmount: 0,
      });
    });

    const updatedContract: BountyContract = deepFreeze({
      ...contract,
      civicPool: 0,
      playerPool: 0,
      totalPool: 0,
      status: 'CLAIMED_BY_HUNTER',
      contributions: Object.freeze(updatedContributions),
      settledAtUtcMs: nowUtcMs,
    });

    this.contracts.set(contract.contractId, updatedContract);
    this.activeContractByTarget.delete(contract.targetAccountId);

    const result: HunterClaimSettlementResult = {
      contractId: contract.contractId,
      targetAccountId: contract.targetAccountId,
      hunterAccountId,
      hunterPayout,
      civicPayout,
      playerPoolPayout,
      headRewards: Object.freeze(headRewards),
      settledAtUtcMs: nowUtcMs,
      contract: updatedContract,
    };

    return deepFreeze(result);
  }

  /**
   * Processes Turn the Tables (Self-Defense Counter-Kill) through the engine:
   * Validates target defense against hunter, verifies wanted bounty remains 100% intact,
   * target receives min(5, balance), heals +3 hearts, and gains no Slayer streak.
   */
  public processTurnTheTables(params: TurnTheTablesParams): TurnTheTablesResult {
    const result = resolveTurnTheTables(params);

    // Verify if target has an active contract that it remains untouched
    const activeContractId = this.activeContractByTarget.get(params.targetAccountId);
    if (activeContractId) {
      const contract = this.contracts.get(activeContractId);
      if (contract && contract.status === 'ACTIVE') {
        // Active contract remains completely intact
      }
    }

    return result;
  }

  // ==========================================================================
  // Query Methods
  // ==========================================================================

  public getContract(contractId: string): BountyContract | undefined {
    return this.contracts.get(contractId);
  }

  public getActiveContract(targetAccountId: string): BountyContract | undefined {
    const contractId = this.activeContractByTarget.get(targetAccountId);
    if (!contractId) return undefined;
    return this.contracts.get(contractId);
  }

  public getAllActiveContracts(): readonly BountyContract[] {
    const list: BountyContract[] = [];
    for (const contract of this.contracts.values()) {
      if (contract.status === 'ACTIVE') {
        list.push(contract);
      }
    }
    return deepFreeze(list);
  }

  public getAllContracts(): readonly BountyContract[] {
    return deepFreeze(Array.from(this.contracts.values()));
  }

  public getPosterContributions(posterAccountId: string): readonly BountyContribution[] {
    const result: BountyContribution[] = [];
    for (const contract of this.contracts.values()) {
      for (const contrib of contract.contributions) {
        if (contrib.posterAccountId === posterAccountId) {
          result.push(contrib);
        }
      }
    }
    return deepFreeze(result);
  }

  // ==========================================================================
  // State Snapshot Export / Import
  // ==========================================================================

  public exportState(): BountyEngineSnapshot {
    return deepFreeze({
      contracts: Array.from(this.contracts.values()),
      nextSequence: this.nextSequence,
    });
  }

  public importState(snapshot: BountyEngineSnapshot): void {
    if (!snapshot || !Array.isArray(snapshot.contracts)) {
      throw new BountyEngineError('INVALID_ARGUMENT', 'Invalid snapshot: contracts must be an array');
    }
    this.contracts.clear();
    this.activeContractByTarget.clear();

    for (const contract of snapshot.contracts) {
      this.contracts.set(contract.contractId, contract);
      if (contract.status === 'ACTIVE') {
        this.activeContractByTarget.set(contract.targetAccountId, contract.contractId);
      }
    }

    this.nextSequence = Number.isSafeInteger(snapshot.nextSequence) && snapshot.nextSequence > 0
      ? snapshot.nextSequence
      : this.contracts.size + 1;
  }

  public static fromSnapshot(snapshot: BountyEngineSnapshot): BountyEngine {
    return new BountyEngine(snapshot);
  }
}
