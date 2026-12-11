/**
 * Pure presentation formatters for Central Town notices.
 *
 * Architectural guarantees:
 * - Pure, deterministic, zero-mutation functions with zero Minecraft runtime or ledger side effects.
 * - Produces ordered, deduplicated notice packets (`PRIVATE` -> `PUBLIC` -> muted `INFO_LINE`).
 * - Sanitizes all player, team, and lot display strings against formatting injection and command chars.
 * - Keeps typed command shortcuts out of player-facing notices and pairs every NPC reference with "NPC".
 * - Truthfully reports paid vs. protected pending-capacity credits from committed receipts only.
 * - Preserves privacy invariants: no target coordinates, no hunter identity on bounty posts, no
 *   radar or Phoenix charge details in public chat, no per-player recovery details in public standings.
 */

import {
  dayOfWeek,
  shiftDateKey,
  utcEpochToChicagoCivil,
} from '../core/lottery_schedule.js';
import type { ArenaFormat, ArenaKind } from '../core/colosseum_engine.js';

// ============================================================================
// Output Schema & Sound Cues
// ============================================================================

export type TownNoticeAudience = 'PUBLIC' | 'PRIVATE';

export type TownNoticeRole =
  | 'PRIVATE_BRIEFING'
  | 'PRIVATE_RECEIPT'
  | 'PRIVATE_WARNING'
  | 'PUBLIC_EVENT'
  | 'INFO_LINE';

export interface TownNoticeSound {
  readonly id: string;
  readonly volume: number;
  readonly pitch: number;
}

export interface TownFormattedNotice {
  readonly audience: TownNoticeAudience;
  readonly role: TownNoticeRole;
  readonly recipientAccountId?: string;
  readonly text: string;
  readonly sound?: TownNoticeSound;
}

export interface TownNoticePacket {
  readonly dedupeKey: string;
  readonly messages: readonly TownFormattedNotice[];
}

/** Single quiet chime for 1-minute collective warnings. */
export const TOWN_QUIET_WARNING_CHIME: TownNoticeSound = Object.freeze({
  id: 'note.bell',
  volume: 0.25,
  pitch: 1.25,
});

/** Light private unlock chime for milestone unlocks (Wind Trail / Rampage / Thunderclap / Phoenix). */
export const TOWN_UNLOCK_CHIME: TownNoticeSound = Object.freeze({
  id: 'note.harp',
  volume: 0.3,
  pitch: 1.35,
});

/** Restrained celebratory cue for verified major awards and Ascension. */
export const TOWN_REWARD_CHIME: TownNoticeSound = Object.freeze({
  id: 'random.levelup',
  volume: 0.4,
  pitch: 1.0,
});

/** Existing restrained arena cue for participants only; public arena chat stays silent. */
export const TOWN_ARENA_PARTICIPANT_CUE: TownNoticeSound = Object.freeze({
  id: 'random.orb',
  volume: 0.35,
  pitch: 1.1,
});

// ============================================================================
// Input Schemas (Connected by Codex to Committed Event Sources)
// ============================================================================

export type DeadlineReminderWindow = '15_MIN' | '1_MIN';

export interface DeadlineReminderInput {
  readonly window: DeadlineReminderWindow;
  readonly nowMs: number;
  readonly deadlineAtMs: number;
  readonly eventId?: string;
  readonly daily?: {
    readonly open: boolean;
    readonly round: number;
    readonly closesAtMs: number;
  };
  readonly mega?: {
    readonly open: boolean;
    readonly funded: boolean;
    readonly roundId: string;
    readonly closesAtMs: number;
  };
  readonly crown?: {
    readonly open: boolean;
    readonly auctionId: string;
    readonly day: number;
    readonly lotName?: string;
    readonly closesAtMs: number;
    readonly settlesAtMs: number;
  };
  readonly competitive?: {
    readonly enabled: boolean;
    readonly wildernessPeaceAtMs?: number;
  };
}

export type EveningTransitionInput =
  | {
      readonly kind: 'HUNT_PAUSED_945';
      readonly dateKey: string;
      readonly peaceAtMs: number;
      readonly resumesAtMs: number;
      readonly saturday?: boolean;
      readonly weeklyActive?: boolean;
      readonly eventId?: string;
    }
  | {
      readonly kind: 'WILDERNESS_PEACE_1000';
      readonly dateKey: string;
      readonly resumesAtMs: number;
      readonly coincidedCutoffs?: readonly ('DAILY' | 'MEGA' | 'CROWN' | 'SATURDAY_STANDINGS')[];
      readonly eventId?: string;
    }
  | {
      readonly kind: 'WILDERNESS_REOPEN_0000';
      readonly dateKey: string;
      readonly competitive: boolean;
      readonly dailyReopens?: boolean;
      readonly megaOpens?: boolean;
      readonly crownDay?: number;
      readonly crownLotName?: string;
      readonly eventId?: string;
    };

export type DailyOutcomeInput =
  | {
      readonly outcome: 'WON';
      readonly round: number;
      readonly winnerAccountId: string;
      readonly winnerName: string;
      readonly prizeCoins: number;
      readonly paidCoins: number;
      readonly pendingCoins: number;
      readonly eventId?: string;
    }
  | {
      readonly outcome: 'ROLLOVER';
      readonly round: number;
      readonly potCoins: number;
      readonly reason: 'NO_QUORUM' | 'EMPTY_POT';
      readonly nextDrawAtMs: number;
      readonly nowMs?: number;
      readonly eventId?: string;
    };

export type MegaOutcomeInput =
  | {
      readonly outcome: 'WON';
      readonly roundId: string;
      readonly winnerAccountId: string;
      readonly winnerName: string;
      readonly prizeCoins: number;
      readonly paidCoins: number;
      readonly pendingCoins: number;
      readonly eventId?: string;
    }
  | {
      readonly outcome: 'CANCELLED_REFUND';
      readonly roundId: string;
      readonly reason: 'NO_QUORUM' | 'CANCELLED';
      readonly buyerCount?: number;
      readonly quorumRequired?: number;
      readonly refundedBuyers?: ReadonlyArray<{
        readonly accountId: string;
        readonly refundCoins: number;
        readonly paidCoins: number;
        readonly pendingCoins: number;
      }>;
      readonly eventId?: string;
    }
  | {
      readonly outcome: 'SKIPPED_UNFUNDED';
      readonly roundId: string;
      readonly requiredCoins: number;
      readonly availableCoins?: number;
      readonly eventId?: string;
    };

export type CrownOutcomeInput =
  | {
      readonly outcome: 'SETTLED';
      readonly auctionId: string;
      readonly day: number;
      readonly lotName: string;
      readonly winnerAccountId: string;
      readonly winnerName: string;
      readonly winningBidCoins: number;
      readonly eventId?: string;
    }
  | {
      readonly outcome: 'NO_BIDS';
      readonly auctionId: string;
      readonly day: number;
      readonly lotName: string;
      readonly eventId?: string;
    }
  | {
      readonly outcome: 'BIDDING_CLOSED_AWAITING_SETTLEMENT';
      readonly auctionId: string;
      readonly day: number;
      readonly lotName: string;
      readonly currentBidCoins: number;
      readonly highBidderName?: string | null;
      readonly settlesAtMs: number;
      readonly nowMs?: number;
      readonly eventId?: string;
    };

export interface CrownOutbidInput {
  readonly auctionId: string;
  readonly day: number;
  readonly lotName: string;
  readonly outbidAccountId: string;
  readonly previousBidCoins: number;
  readonly newHighBidCoins: number;
  readonly escrowDisposition: 'CREDITED' | 'PENDING_CAPACITY' | 'PARTIAL_PENDING';
  readonly refundedCoins: number;
  readonly pendingCoins: number;
  readonly closesAtMs: number;
  readonly nowMs?: number;
  readonly eventId?: string;
}

export type StreakMilestoneInput =
  | {
      readonly milestone: 3;
      readonly accountId: string;
      readonly playerName: string;
      readonly eventId?: string;
    }
  | {
      readonly milestone: 4;
      readonly accountId: string;
      readonly eventId?: string;
    }
  | {
      readonly milestone: 5;
      readonly accountId: string;
      readonly playerName: string;
      readonly civicBountyFunded: boolean;
      readonly civicBountyCoins: number;
      readonly huntPaused: boolean;
      readonly resumesAtMs?: number;
      readonly nowMs?: number;
      readonly eventId?: string;
    }
  | {
      readonly milestone: 7;
      readonly accountId: string;
      readonly playerName: string;
      readonly phoenixArmed: boolean;
      readonly phoenixConsumed?: boolean;
      readonly eventId?: string;
    }
  | {
      readonly milestone: 9;
      readonly accountId: string;
      readonly eventId?: string;
    }
  | {
      readonly milestone: 10;
      readonly accountId: string;
      readonly playerName: string;
      readonly funded: boolean;
      readonly treasuryPrizeCoins: 0 | 100 | 200;
      readonly sweptBountyCoins: number;
      readonly totalAwardCoins: number;
      readonly paidCoins: number;
      readonly pendingCoins: number;
      readonly bestStreak: number;
      readonly careerKills: number;
      readonly eventId?: string;
    };

export interface PhoenixStatusInput {
  readonly status: 'ARMED' | 'USED' | 'UNCERTAIN_RESTART';
  readonly accountId: string;
  readonly leaseId: number;
  readonly eventId?: string;
}

export interface BountyPostedInput {
  readonly kind: 'NEW_EPISODE' | 'CONTRIBUTION';
  readonly episode: number;
  readonly contributionId: string;
  readonly posterAccountId: string;
  readonly targetAccountId: string;
  readonly targetName: string;
  readonly amountCoins: number;
  readonly totalPoolCoins: number;
  readonly feeCoins: number;
  readonly expiresAtMs: number;
  readonly huntPaused: boolean;
  readonly resumesAtMs?: number;
  readonly nowMs?: number;
  readonly eventId?: string;
}

export interface BountyClaimInput {
  readonly hunterAccountId: string;
  readonly hunterName: string;
  readonly targetAccountId: string;
  readonly targetName: string;
  readonly amountCoins: number;
  readonly paidCoins: number;
  readonly pendingCoins: number;
  /** Non-zero active Rampage/Thunderclap streak (>= 5) ended by this verified bounty claim. */
  readonly stoppedStreak?: number;
  readonly eventId?: string;
}

export interface BountyExpiryInput {
  readonly episode: number;
  readonly targetAccountId: string;
  readonly targetName: string;
  readonly targetSurvivedCoins: number;
  readonly targetPaidCoins: number;
  readonly targetPendingCoins: number;
  readonly survivalForfeited: boolean;
  readonly posterRefunds: ReadonlyArray<{
    readonly accountId: string;
    readonly refundCoins: number;
    readonly paidCoins: number;
    readonly pendingCoins: number;
    readonly forfeited: boolean;
  }>;
  readonly eventId?: string;
}

export type SaturdayStandingsInput =
  | {
      readonly kind: 'ROSTER_LOCKED';
      readonly weekKey: string;
      readonly weeklyLaunched: boolean;
      readonly cutoffAtMs: number;
      readonly nowMs?: number;
      readonly eventId?: string;
    }
  | {
      readonly kind: 'FROZEN';
      readonly weekKey: string;
      readonly wealthWinners: readonly string[];
      readonly wildernessWinners: readonly string[];
      readonly topMerchants: readonly string[];
      readonly topHunters: readonly string[];
      readonly wealthReward?: {
        readonly due: number;
        readonly paid: number;
        readonly shortfall: number;
      };
      readonly charterStatus: 'NONE' | 'PENDING' | 'FUNDED' | 'EXPIRED';
      readonly playerRecoveries?: ReadonlyArray<{
        readonly accountId: string;
        readonly message: string;
      }>;
      readonly eventId?: string;
    }
  | {
      readonly kind: 'HELD';
      readonly weekKey: string;
      readonly eventId?: string;
    };

export interface ColosseumLobbyOpenedInput {
  readonly lobbyGeneration: number;
  readonly isPublic: boolean;
  readonly kind: ArenaKind;
  readonly mode: ArenaFormat;
  readonly stakeCoins: number | null;
  readonly hostName: string;
  readonly eventId?: string;
}

export interface ColosseumCheckpointInput {
  readonly matchId: string;
  readonly admissionDeadlineMs: number;
  readonly nowMs?: number;
  readonly fighters: ReadonlyArray<{
    readonly accountId: string;
    readonly alreadyAdmitted: boolean;
  }>;
  readonly eventId?: string;
}

export interface ColosseumLiveInput {
  readonly matchId: string;
  readonly phase: 'QUEUED' | 'STAGING' | 'ACTIVE' | 'GG' | 'SETTLED' | 'CANCELLED';
  readonly kind: ArenaKind;
  readonly mode: ArenaFormat;
  readonly fighterCount: number;
  readonly sideANames?: readonly string[];
  readonly sideBNames?: readonly string[];
  readonly eventId?: string;
}

export interface ColosseumParticipantSettlementInput {
  readonly accountId: string;
  readonly payoutCoins: number;
  readonly refundCoins: number;
  readonly feeCoins: number;
  readonly paidCoins: number;
  readonly pendingCoins: number;
  readonly initialRating?: number;
  readonly newRating?: number;
  readonly ratingDelta?: number;
  readonly outcomeLabel: 'WON' | 'LOST' | 'DRAW' | 'WITHDRAWN' | 'FORFEITED';
}

export interface ColosseumResultInput {
  readonly matchId: string;
  readonly settled: boolean;
  readonly kind: ArenaKind;
  readonly mode: ArenaFormat;
  readonly outcome: 'DECISIVE' | 'DRAW';
  readonly winnerNameOrTeam?: string;
  readonly rankedRefundConfirmed?: boolean;
  readonly participants: readonly ColosseumParticipantSettlementInput[];
  readonly eventId?: string;
}

export interface ColosseumCancelledInput {
  readonly lobbyOrMatchId: string;
  readonly kind: ArenaKind;
  readonly mode: ArenaFormat;
  readonly previouslyAnnounced: boolean;
  readonly authoritativeRefundVerified?: boolean;
  readonly eventId?: string;
}

// ============================================================================
// Sanitization & Time Formatting Helpers
// ============================================================================

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/**
 * Strips all Minecraft `§.` formatting sequences, control characters, and command-injection
 * punctuation from player/team names with surrogate-safe truncation.
 */
export function sanitizeTownPlayerName(raw: string | undefined | null, maxLength = 24): string {
  if (raw === undefined || raw === null) return 'Unknown';
  let s = String(raw)
    .replace(/§./g, '')
    .replace(/[/@"'`\\;$<>]/g, '')
    .replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length === 0) return 'Unknown';
  if (s.length > maxLength) {
    const code = s.charCodeAt(maxLength - 1);
    s = code >= 0xd800 && code <= 0xdbff ? s.slice(0, maxLength - 1) : s.slice(0, maxLength);
  }
  return s.length > 0 ? s : 'Unknown';
}

/**
 * Sanitizes descriptive labels (lot names, private status notes) without stripping benign
 * English punctuation like apostrophes or hyphens, while removing all `§.` codes and controls.
 */
export function sanitizeTownLabel(
  raw: string | undefined | null,
  fallback: string,
  maxLength = 48
): string {
  if (raw === undefined || raw === null) return fallback;
  let cleaned = String(raw)
    .replace(/§./g, '')
    .replace(/[/@"'`\\;$<>]/g, '')
    .replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return fallback;
  const chars = Array.from(cleaned);
  if (chars.length > maxLength) {
    cleaned = chars.slice(0, maxLength).join('');
  }
  return cleaned;
}

/**
 * Formats an epoch millisecond timestamp in America/Chicago civil 12-hour clock form
 * (e.g. `10:00 p.m. Chicago`, `9:30 p.m. Chicago`, `midnight Chicago`, or `Sun midnight Chicago`).
 */
export function formatTownChicagoTime(epochMs: number, referenceNowMs?: number): string {
  const civil = utcEpochToChicagoCivil(epochMs);
  const clockText =
    civil.hour === 0 && civil.minute === 0
      ? 'midnight'
      : `${civil.hour % 12 === 0 ? 12 : civil.hour % 12}:${String(civil.minute).padStart(2, '0')} ${civil.hour < 12 ? 'a.m.' : 'p.m.'}`;

  if (referenceNowMs === undefined) {
    return `${clockText} Chicago`;
  }

  const refCivil = utcEpochToChicagoCivil(referenceNowMs);
  if (refCivil.dateKey === civil.dateKey) {
    return `${clockText} Chicago`;
  }
  if (civil.hour === 0 && civil.minute === 0 && shiftDateKey(refCivil.dateKey, 1) === civil.dateKey) {
    return 'midnight Chicago';
  }
  const dow = SHORT_WEEKDAYS[dayOfWeek(civil.year, civil.month, civil.day)];
  // Include weekday for nearby dates within a week, or full dateKey if further away.
  for (let offset = 1; offset <= 6; offset++) {
    if (shiftDateKey(refCivil.dateKey, offset) === civil.dateKey) {
      return `${dow} ${clockText} Chicago`;
    }
  }
  return `${civil.dateKey} ${clockText} Chicago`;
}

function formatCoins(coins: number): number {
  return Number.isSafeInteger(coins) && coins >= 0 ? coins : Math.max(0, Math.floor(coins || 0));
}

function formatCreditStatusSentence(totalCoins: number, paidCoins: number, pendingCoins: number): string {
  const total = formatCoins(totalCoins);
  const paid = formatCoins(paidCoins);
  const pending = formatCoins(pendingCoins);
  if (total === 0) {
    return 'No coins awarded.';
  }
  if (pending === 0) {
    return `${paid} coins credited to your bank account.`;
  }
  if (paid > 0) {
    return `${paid} coins credited; ${pending} coins protected pending account capacity at the Central Bank.`;
  }
  return `All ${pending} coins protected pending account capacity at the Central Bank.`;
}

function joinList(items: readonly string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

export function formatArenaLabel(kind: ArenaKind, mode: ArenaFormat): string {
  if (kind === 'FFA' || mode === 'ffa') return 'FFA';
  return `${kind === 'RANKED' ? 'Ranked' : 'Casual'} ${mode}`;
}

// ============================================================================
// 1. Gazebo Deadlines & Evening Schedule Formatters
// ============================================================================

export function formatDeadlineReminderNotice(input: DeadlineReminderInput): TownNoticePacket {
  const minuteCount = input.window === '15_MIN' ? 15 : 1;
  const chime = input.window === '1_MIN' ? TOWN_QUIET_WARNING_CHIME : undefined;
  const dailyOpen = Boolean(input.daily?.open && input.daily.closesAtMs === input.deadlineAtMs);
  const megaOpen = Boolean(input.mega?.open && input.mega.funded && input.mega.closesAtMs === input.deadlineAtMs);
  const crownOpen = Boolean(input.crown?.open && input.crown.closesAtMs === input.deadlineAtMs);
  const peaceCoincides = Boolean(
    input.window === '1_MIN' &&
      input.competitive?.enabled &&
      input.competitive.wildernessPeaceAtMs === input.deadlineAtMs
  );

  const ids: string[] = [];
  if (dailyOpen) ids.push(`daily:${input.daily!.round}`);
  if (megaOpen) ids.push(`mega:${input.mega!.roundId}`);
  if (crownOpen) ids.push(`crown:${input.crown!.auctionId}`);
  if (peaceCoincides) ids.push('peace');
  const dedupeKey = input.eventId ?? `deadline:${input.deadlineAtMs}:${input.window}:${ids.join('+') || 'none'}`;

  const deadlineClock = formatTownChicagoTime(input.deadlineAtMs, input.nowMs);
  const serviceLabels: string[] = [];
  if (dailyOpen) serviceLabels.push('Daily Lottery');
  if (megaOpen) serviceLabels.push('Mega Lottery');
  if (crownOpen) serviceLabels.push('Crown bidding');

  if (serviceLabels.length === 0) {
    if (!peaceCoincides) {
      return { dedupeKey, messages: [] };
    }
    return {
      dedupeKey,
      messages: [
        {
          audience: 'PUBLIC',
          role: 'PUBLIC_EVENT',
          text: `§e[Wilderness]§r Wilderness peace begins at ${deadlineClock} in ${minuteCount} min. Colosseum matches can continue.`,
          ...(chime ? { sound: chime } : {}),
        },
      ],
    };
  }

  const hasSeparateSettle =
    crownOpen && input.crown!.settlesAtMs > input.crown!.closesAtMs;
  const settleNote = hasSeparateSettle
    ? ` (settlement at ${formatTownChicagoTime(input.crown!.settlesAtMs, input.nowMs)})`
    : '';
  const verb = serviceLabels.length > 1 ? 'close' : crownOpen ? 'closes' : 'sales close';
  const peaceClause = peaceCoincides ? ', and wilderness peace begins' : '';
  const hasTickets = dailyOpen || megaOpen;
  const actionPurpose =
    hasTickets && crownOpen ? 'tickets or bids' : hasTickets ? 'tickets' : 'bids';

  const headline = `${joinList(serviceLabels)} ${verb} at ${deadlineClock} in ${minuteCount} min${settleNote}${peaceClause}. Speak to the Lottery & Auctions NPC in the gazebo for ${actionPurpose}.`;

  return {
    dedupeKey,
    messages: [
      {
        audience: 'PUBLIC',
        role: 'PUBLIC_EVENT',
        text: `§6[Gazebo]§r ${headline}`,
        ...(chime ? { sound: chime } : {}),
      },
    ],
  };
}

export function formatEveningTransitionNotice(input: EveningTransitionInput): TownNoticePacket {
  if (input.kind === 'HUNT_PAUSED_945') {
    const peaceClock = formatTownChicagoTime(input.peaceAtMs, input.peaceAtMs);
    const resumeClock = formatTownChicagoTime(input.resumesAtMs, input.peaceAtMs);
    const rosterNote = input.saturday
      ? input.weeklyActive
        ? ' Team rosters are locked until verified Saturday freeze.'
        : ' Team rosters are locked until midnight Chicago.'
      : '';
    return {
      dedupeKey: input.eventId ?? `evening:${input.dateKey}:HUNT_PAUSED_945`,
      messages: [
        {
          audience: 'PUBLIC',
          role: 'PUBLIC_EVENT',
          text: `§e[Wilderness]§r Bounties and Rampage tracking pause until ${resumeClock}; wilderness peace begins at ${peaceClock}.${rosterNote}`,
        },
      ],
    };
  }

  if (input.kind === 'WILDERNESS_PEACE_1000') {
    const resumeClock = formatTownChicagoTime(input.resumesAtMs, input.resumesAtMs - 60_000);
    const cutoffNames = (input.coincidedCutoffs ?? []).map((kind) => {
      switch (kind) {
        case 'DAILY':
          return 'Daily Lottery';
        case 'MEGA':
          return 'Mega Lottery';
        case 'CROWN':
          return 'Crown bidding';
        case 'SATURDAY_STANDINGS':
          return 'Saturday standings';
      }
    });
    const cutoffPrefix =
      cutoffNames.length > 0 ? `${joinList(cutoffNames)} closed; ` : '';
    const peaceSentence =
      cutoffPrefix.length > 0
        ? `${cutoffPrefix}wilderness peace is active until ${resumeClock}. Colosseum matches can continue.`
        : `Wilderness peace is active until ${resumeClock}. Colosseum matches can continue.`;
    return {
      dedupeKey: input.eventId ?? `evening:${input.dateKey}:WILDERNESS_PEACE_1000`,
      messages: [
        {
          audience: 'PUBLIC',
          role: 'PUBLIC_EVENT',
          text: `§a[Wilderness]§r ${peaceSentence}`,
        },
      ],
    };
  }

  const reopenExtras: string[] = [];
  if (input.dailyReopens) reopenExtras.push('Daily Lottery is open');
  if (input.megaOpens) reopenExtras.push('Mega Lottery window is open');
  if (input.crownDay !== undefined && input.crownLotName) {
    reopenExtras.push(`Crown Day ${input.crownDay} (${sanitizeTownLabel(input.crownLotName, 'Daily lot')}) is open`);
  }
  const extraText =
    reopenExtras.length > 0
      ? ` ${reopenExtras.join('; ')}. Speak to the Lottery & Auctions NPC in the gazebo.`
      : '';
  const base = input.competitive
    ? 'Wilderness PvP and unexpired bounty hunts have resumed. Colosseum matches remain open.'
    : 'Bounty hunting has resumed. Colosseum matches remain open.';
  return {
    dedupeKey: input.eventId ?? `evening:${input.dateKey}:WILDERNESS_REOPEN_0000`,
    messages: [
      {
        audience: 'PUBLIC',
        role: 'PUBLIC_EVENT',
        text: `§a[Wilderness]§r ${base}${extraText}`,
      },
    ],
  };
}

// ============================================================================
// 2. Lottery & Crown Auction Outcomes
// ============================================================================

export function formatDailyOutcomeNotice(input: DailyOutcomeInput): TownNoticePacket {
  if (input.outcome === 'WON') {
    const winner = sanitizeTownPlayerName(input.winnerName);
    const prize = formatCoins(input.prizeCoins);
    const credit = formatCreditStatusSentence(prize, input.paidCoins, input.pendingCoins);
    return {
      dedupeKey: input.eventId ?? `daily:won:${input.round}:${input.winnerAccountId}`,
      messages: [
        {
          audience: 'PRIVATE',
          role: 'PRIVATE_RECEIPT',
          recipientAccountId: input.winnerAccountId,
          text: `§a[Daily Lottery]§r You won ${prize} coins in Daily Round #${input.round}! ${credit}`,
        },
        {
          audience: 'PUBLIC',
          role: 'PUBLIC_EVENT',
          text: `§6[Daily Lottery]§r ${winner} won ${prize} coins in Daily Round #${input.round}!`,
          sound: TOWN_REWARD_CHIME,
        },
      ],
    };
  }

  const pot = formatCoins(input.potCoins);
  const nextClock = formatTownChicagoTime(input.nextDrawAtMs, input.nowMs);
  const reasonText =
    input.reason === 'NO_QUORUM' ? 'not enough distinct buyers' : 'no funded pot';
  return {
    dedupeKey: input.eventId ?? `daily:rollover:${input.round}`,
    messages: [
      {
        audience: 'PUBLIC',
        role: 'PUBLIC_EVENT',
        text: `§6[Daily Lottery]§r Daily Round #${input.round} rolled over (${reasonText}); ${pot} coins carry forward to the next draw at ${nextClock}.`,
      },
    ],
  };
}

export function formatMegaOutcomeNotice(input: MegaOutcomeInput): TownNoticePacket {
  if (input.outcome === 'WON') {
    const winner = sanitizeTownPlayerName(input.winnerName);
    const prize = formatCoins(input.prizeCoins);
    const credit = formatCreditStatusSentence(prize, input.paidCoins, input.pendingCoins);
    return {
      dedupeKey: input.eventId ?? `mega:won:${input.roundId}:${input.winnerAccountId}`,
      messages: [
        {
          audience: 'PRIVATE',
          role: 'PRIVATE_RECEIPT',
          recipientAccountId: input.winnerAccountId,
          text: `§a[Mega Lottery]§r You won ${prize} coins in ${input.roundId}! ${credit}`,
        },
        {
          audience: 'PUBLIC',
          role: 'PUBLIC_EVENT',
          text: `§6[Mega Lottery]§r ${winner} won ${prize} coins in the Saturday Mega Lottery (${input.roundId})!`,
          sound: TOWN_REWARD_CHIME,
        },
      ],
    };
  }

  if (input.outcome === 'CANCELLED_REFUND') {
    const quorumText =
      input.reason === 'NO_QUORUM'
        ? input.buyerCount !== undefined && input.quorumRequired !== undefined
          ? `${input.buyerCount}/${input.quorumRequired} distinct buyers`
          : 'fewer than three distinct buyers'
        : 'round cancelled';
    const buyerReceipts: TownFormattedNotice[] = (input.refundedBuyers ?? []).map((row) => ({
      audience: 'PRIVATE',
      role: 'PRIVATE_RECEIPT',
      recipientAccountId: row.accountId,
      text: `§e[Mega Lottery]§r ${input.roundId} was cancelled (${quorumText}). Refund of ${formatCoins(row.refundCoins)} coins: ${formatCreditStatusSentence(row.refundCoins, row.paidCoins, row.pendingCoins)}`,
    }));
    return {
      dedupeKey: input.eventId ?? `mega:cancelled:${input.roundId}`,
      messages: [
        ...buyerReceipts,
        {
          audience: 'PUBLIC',
          role: 'PUBLIC_EVENT',
          text: `§e[Mega Lottery]§r This week’s Mega Lottery (${input.roundId}) was cancelled (${quorumText}). All tickets were 100% refunded (credited or protected pending account capacity).`,
        },
      ],
    };
  }

  return {
    dedupeKey: input.eventId ?? `mega:skipped:${input.roundId}`,
    messages: [
      {
        audience: 'PUBLIC',
        role: 'PUBLIC_EVENT',
        text: `§e[Mega Lottery]§r Saturday Mega Lottery (${input.roundId}) is skipped this week: Royal Treasury reserve did not reach ${formatCoins(input.requiredCoins)} coins before the Saturday 12:00 p.m. Chicago cutoff.`,
      },
    ],
  };
}

export function formatCrownOutcomeNotice(input: CrownOutcomeInput): TownNoticePacket {
  const lot = sanitizeTownLabel(input.lotName, `Crown Day ${input.day}`);
  if (input.outcome === 'SETTLED') {
    const winner = sanitizeTownPlayerName(input.winnerName);
    const bid = formatCoins(input.winningBidCoins);
    return {
      dedupeKey: input.eventId ?? `crown:settled:${input.auctionId}`,
      messages: [
        {
          audience: 'PRIVATE',
          role: 'PRIVATE_RECEIPT',
          recipientAccountId: input.winnerAccountId,
          text: `§6[Crown Auction]§r You won ${lot}! Speak to the Lottery & Auctions NPC in the gazebo and choose Open auction, then My auction winnings.`,
        },
        {
          audience: 'PUBLIC',
          role: 'PUBLIC_EVENT',
          text: `§6[Crown Auction]§r ${winner} won Day ${input.day} (${lot}) for ${bid} coins!`,
          sound: TOWN_REWARD_CHIME,
        },
      ],
    };
  }

  if (input.outcome === 'NO_BIDS') {
    return {
      dedupeKey: input.eventId ?? `crown:no_bids:${input.auctionId}`,
      messages: [
        {
          audience: 'PUBLIC',
          role: 'PUBLIC_EVENT',
          text: `§6[Crown Auction]§r Day ${input.day} (${lot}) closed with no bids.`,
        },
      ],
    };
  }

  const settleClock = formatTownChicagoTime(input.settlesAtMs, input.nowMs);
  const currentBid = formatCoins(input.currentBidCoins);
  const leaderText =
    currentBid > 0 && input.highBidderName
      ? ` with ${sanitizeTownPlayerName(input.highBidderName)} leading at ${currentBid} coins`
      : ' with no bids';
  return {
    dedupeKey: input.eventId ?? `crown:bidding_closed:${input.auctionId}`,
    messages: [
      {
        audience: 'PUBLIC',
        role: 'PUBLIC_EVENT',
        text: `§6[Crown Auction]§r Bidding closed for Day ${input.day} (${lot})${leaderText}. Settlement runs at ${settleClock}.`,
      },
    ],
  };
}

export function formatCrownOutbidNotice(input: CrownOutbidInput): TownNoticePacket {
  const lot = sanitizeTownLabel(input.lotName, `Crown Day ${input.day}`);
  const closeClock = formatTownChicagoTime(input.closesAtMs, input.nowMs);
  const newHigh = formatCoins(input.newHighBidCoins);
  const refunded = formatCoins(input.refundedCoins);
  const pending = formatCoins(input.pendingCoins);

  let escrowText: string;
  if (input.escrowDisposition === 'CREDITED') {
    escrowText = `Your ${refunded} coins returned to your bank account.`;
  } else if (input.escrowDisposition === 'PENDING_CAPACITY') {
    escrowText = `Your ${pending} coins are protected pending account capacity at the Central Bank.`;
  } else {
    escrowText = `${refunded} coins returned to your bank account; ${pending} coins are protected pending account capacity at the Central Bank.`;
  }

  return {
    dedupeKey: input.eventId ?? `crown:outbid:${input.auctionId}:${input.outbidAccountId}:${newHigh}`,
    messages: [
      {
        audience: 'PRIVATE',
        role: 'PRIVATE_RECEIPT',
        recipientAccountId: input.outbidAccountId,
        text: `§e[Crown Auction]§r You were outbid on Day ${input.day} (${lot}); high bid is now ${newHigh} coins. ${escrowText} Speak to the Lottery & Auctions NPC in the gazebo before ${closeClock} to bid again.`,
      },
    ],
  };
}

// ============================================================================
// 3. Wilderness Streak Milestones (3 / 4 / 5 / 7 / 9 / 10) & Phoenix Defiance
// ============================================================================

export function formatStreakMilestoneNotice(input: StreakMilestoneInput): TownNoticePacket {
  if (input.milestone === 3) {
    const player = sanitizeTownPlayerName(input.playerName);
    return {
      dedupeKey: input.eventId ?? `streak:${input.accountId}:3`,
      messages: [
        {
          audience: 'PRIVATE',
          role: 'PRIVATE_BRIEFING',
          recipientAccountId: input.accountId,
          text: '§3[Killing Spree]§r 3-kill streak! Wind Trail unlocked. Eligible kills give 5s of Speed I and refill hunger and saturation.',
          sound: TOWN_UNLOCK_CHIME,
        },
        {
          audience: 'PUBLIC',
          role: 'PUBLIC_EVENT',
          text: `§e[Wilderness]§r ${player} unlocked Wind Trail at 3 kills. Stop the streak before 5, when Rampage unlocks.`,
        },
        {
          audience: 'PUBLIC',
          role: 'INFO_LINE',
          text: '§7[Power-up Info] Wind Trail gives 5 seconds of Speed I and refills hunger and saturation after an eligible wilderness kill.',
        },
      ],
    };
  }

  if (input.milestone === 4) {
    return {
      dedupeKey: input.eventId ?? `streak:${input.accountId}:4`,
      messages: [
        {
          audience: 'PRIVATE',
          role: 'PRIVATE_WARNING',
          recipientAccountId: input.accountId,
          text: '§eOne eligible kill from Rampage.',
        },
      ],
    };
  }

  if (input.milestone === 5) {
    const player = sanitizeTownPlayerName(input.playerName);
    const coins = formatCoins(input.civicBountyCoins);
    let bountySuffix = '';
    if (input.civicBountyFunded && coins > 0) {
      if (input.huntPaused && input.resumesAtMs !== undefined) {
        const resumeClock = formatTownChicagoTime(input.resumesAtMs, input.nowMs);
        bountySuffix = ` ${coins}-coin civic bounty active; hunting resumes at ${resumeClock}. Speak to the Bounties NPC in the gazebo.`;
      } else {
        bountySuffix = ` ${coins}-coin civic bounty. Speak to the Bounties NPC in the gazebo.`;
      }
    }

    return {
      dedupeKey: input.eventId ?? `streak:${input.accountId}:5`,
      messages: [
        {
          audience: 'PRIVATE',
          role: 'PRIVATE_BRIEFING',
          recipientAccountId: input.accountId,
          text: '§3[Rampage]§r Speed II, Night Vision, and Flame Strikes unlocked. Eligible kills refill hunger and saturation.',
          sound: TOWN_UNLOCK_CHIME,
        },
        {
          audience: 'PUBLIC',
          role: 'PUBLIC_EVENT',
          text: `§c[Rampage]§r ${player} hit 5 kills and unlocked Flame Strikes. Stop the streak before 7, when Thunderclap unlocks.${bountySuffix}`,
        },
        {
          audience: 'PUBLIC',
          role: 'INFO_LINE',
          text: '§7[Power-up Info] Flame Strikes briefly sets targets on fire with melee hits. Rampage also grants Speed II and Night Vision while the streak lasts, and eligible wilderness kills refill hunger and saturation.',
        },
      ],
    };
  }

  if (input.milestone === 7) {
    const player = sanitizeTownPlayerName(input.playerName);
    const phoenixClause = input.phoenixArmed
      ? ' Phoenix ready: one fatal hit will be intercepted and consume the charge.'
      : input.phoenixConsumed
        ? ' Phoenix Defiance charge was already spent for this streak.'
        : '';

    return {
      dedupeKey: input.eventId ?? `streak:${input.accountId}:7`,
      messages: [
        {
          audience: 'PRIVATE',
          role: 'PRIVATE_BRIEFING',
          recipientAccountId: input.accountId,
          text: `§3[Thunderclap]§r 7-kill streak! Strength I unlocked, and jump critical hits now slow targets for 2 seconds. This streak is eligible for Phoenix Defiance.${phoenixClause}`,
          sound: TOWN_UNLOCK_CHIME,
        },
        {
          audience: 'PUBLIC',
          role: 'PUBLIC_EVENT',
          text: `§c[Wilderness]§r ${player} unlocked Thunderclap at 7 kills. They’re closing in on Ascension at 10. Stop the streak before they get there!`,
        },
        {
          audience: 'PUBLIC',
          role: 'INFO_LINE',
          text: '§7[Power-up Info] Thunderclap grants Strength I while the streak lasts and slows players hit by jump criticals for 2 seconds. The streak is also eligible for Phoenix Defiance, which can intercept one fatal hit when armed.',
        },
      ],
    };
  }

  if (input.milestone === 9) {
    return {
      dedupeKey: input.eventId ?? `streak:${input.accountId}:9`,
      messages: [
        {
          audience: 'PRIVATE',
          role: 'PRIVATE_WARNING',
          recipientAccountId: input.accountId,
          text: '§6One eligible kill from Ascension.',
        },
      ],
    };
  }

  // 10-kill Ascension
  const player = sanitizeTownPlayerName(input.playerName);
  const savedPrize = input.funded ? formatCoins(input.treasuryPrizeCoins) : 0;
  const sweptBounty = formatCoins(input.sweptBountyCoins);
  const totalAward = formatCoins(input.totalAwardCoins);
  const bountyPart =
    sweptBounty > 0
      ? `Active bounty swept: ${sweptBounty} coins (total award: ${totalAward} coins).`
      : 'No active bounty on you.';
  const creditPart =
    totalAward === 0
      ? 'No coins awarded (unfunded cycle).'
      : formatCreditStatusSentence(totalAward, input.paidCoins, input.pendingCoins);
  const publicPrizeText = input.funded
    ? `Treasury prize: ${savedPrize} coins.`
    : 'Treasury prize: 0 coins (unfunded cycle).';

  return {
    dedupeKey: input.eventId ?? `streak:${input.accountId}:10`,
    messages: [
      {
        audience: 'PRIVATE',
        role: 'PRIVATE_BRIEFING',
        recipientAccountId: input.accountId,
        text: `§6[Ascension]§r You reached 10 eligible wilderness kills! Treasury prize: ${savedPrize} coins. ${bountyPart} ${creditPart} Your current streak and its powers reset. Your best streak (${formatCoins(input.bestStreak)}) and career kills (${formatCoins(input.careerKills)}) carry forward.`,
      },
      {
        audience: 'PUBLIC',
        role: 'PUBLIC_EVENT',
        text: `§6[Ascension]§r ${player} reached Ascension with a 10-kill streak! ${publicPrizeText} Speak to the Bounties NPC in the gazebo and choose Hall of Fame.`,
        sound: TOWN_REWARD_CHIME,
      },
      {
        audience: 'PUBLIC',
        role: 'INFO_LINE',
        text: '§7[Ascension Info] Ascension retires the streak and resets its powers. Any active bounty on the player is added to their award.',
      },
    ],
  };
}

export function formatPhoenixStatusNotice(input: PhoenixStatusInput): TownNoticePacket {
  if (input.status === 'ARMED') {
    return {
      dedupeKey: input.eventId ?? `phoenix:${input.accountId}:${input.leaseId}:ARMED`,
      messages: [
        {
          audience: 'PRIVATE',
          role: 'PRIVATE_BRIEFING',
          recipientAccountId: input.accountId,
          text: '§3[Phoenix]§r Phoenix ready: your streak charge is armed and will intercept one fatal wilderness hit.',
        },
      ],
    };
  }
  if (input.status === 'USED') {
    return {
      dedupeKey: input.eventId ?? `phoenix:${input.accountId}:${input.leaseId}:USED`,
      messages: [
        {
          audience: 'PRIVATE',
          role: 'PRIVATE_WARNING',
          recipientAccountId: input.accountId,
          text: '§6[Phoenix]§r Phoenix Defiance intercepted a fatal hit! Its charge is now spent for this streak; your streak is preserved.',
          sound: TOWN_UNLOCK_CHIME,
        },
      ],
    };
  }
  return {
    dedupeKey: input.eventId ?? `phoenix:${input.accountId}:${input.leaseId}:UNCERTAIN_RESTART`,
    messages: [
      {
        audience: 'PRIVATE',
        role: 'PRIVATE_WARNING',
        recipientAccountId: input.accountId,
        text: '§e[Phoenix]§r A restart left your previous Phoenix Defiance charge uncertain. It counts as spent for this streak; your streak itself is preserved.',
      },
    ],
  };
}

// ============================================================================
// 4. Player Bounties (Post / Contribution / Claim / Expiry)
// ============================================================================

export function formatBountyPostedNotice(input: BountyPostedInput): TownNoticePacket {
  const target = sanitizeTownPlayerName(input.targetName);
  const amount = formatCoins(input.amountCoins);
  const pool = formatCoins(input.totalPoolCoins);
  const fee = formatCoins(input.feeCoins);
  const expiryText = formatTownChicagoTime(input.expiresAtMs, input.nowMs);

  const posterReceipt: TownFormattedNotice = {
    audience: 'PRIVATE',
    role: 'PRIVATE_RECEIPT',
    recipientAccountId: input.posterAccountId,
    text:
      input.kind === 'NEW_EPISODE'
        ? `§a[Bounty]§r Posted ${amount} coins on ${target} (${fee}c non-refundable fee). Deadline: ${expiryText}.`
        : `§a[Bounty]§r Added ${amount} coins to the bounty on ${target} (active pool: ${pool} coins; ${fee}c non-refundable fee). Deadline: ${expiryText}.`,
  };

  const targetNotice: TownFormattedNotice = {
    audience: 'PRIVATE',
    role: 'PRIVATE_WARNING',
    recipientAccountId: input.targetAccountId,
    text:
      input.kind === 'NEW_EPISODE'
        ? `§c[Bounty]§r A ${amount}-coin bounty was posted on you (active pool: ${pool} coins). Deadline: ${expiryText}.`
        : `§c[Bounty]§r ${amount} coins added to the bounty on you (active pool: ${pool} coins). Deadline: ${expiryText}.`,
  };

  if (input.kind === 'CONTRIBUTION') {
    // Later contributions update private receipts without repeating the public alert.
    return {
      dedupeKey: input.eventId ?? `bounty:contrib:${input.targetAccountId}:${input.episode}:${input.contributionId}`,
      messages: [posterReceipt, targetNotice],
    };
  }

  const pauseClause =
    input.huntPaused && input.resumesAtMs !== undefined
      ? ` Hunting resumes at ${formatTownChicagoTime(input.resumesAtMs, input.nowMs)}.`
      : '';

  return {
    dedupeKey: input.eventId ?? `bounty:episode:${input.targetAccountId}:${input.episode}`,
    messages: [
      posterReceipt,
      targetNotice,
      {
        audience: 'PUBLIC',
        role: 'PUBLIC_EVENT',
        text: `§c[Bounty]§r A ${amount}-coin bounty is posted on ${target}.${pauseClause} Speak to the Bounties NPC in the gazebo.`,
      },
    ],
  };
}

export function formatBountyClaimNotice(input: BountyClaimInput): TownNoticePacket {
  const hunter = sanitizeTownPlayerName(input.hunterName);
  const target = sanitizeTownPlayerName(input.targetName);
  const amount = formatCoins(input.amountCoins);
  const credit = formatCreditStatusSentence(amount, input.paidCoins, input.pendingCoins);
  const streakStoppedSuffix =
    input.stoppedStreak !== undefined && input.stoppedStreak >= 5
      ? ` ${hunter} stopped ${target}’s ${formatCoins(input.stoppedStreak)}-kill streak!`
      : '';

  return {
    dedupeKey: input.eventId ?? `bounty:claim:${input.hunterAccountId}:${input.targetAccountId}:${amount}`,
    messages: [
      {
        audience: 'PRIVATE',
        role: 'PRIVATE_RECEIPT',
        recipientAccountId: input.hunterAccountId,
        text: `§a[Bounty]§r Claimed ${amount} coins for defeating ${target}. ${credit}`,
      },
      {
        audience: 'PUBLIC',
        role: 'PUBLIC_EVENT',
        text: `§a[Bounty]§r ${hunter} claimed the ${amount}-coin bounty on ${target}!${streakStoppedSuffix}`,
        sound: TOWN_REWARD_CHIME,
      },
    ],
  };
}

export function formatBountyExpiryNotice(input: BountyExpiryInput): TownNoticePacket {
  const target = sanitizeTownPlayerName(input.targetName);
  const messages: TownFormattedNotice[] = [];

  if (input.targetSurvivedCoins > 0) {
    const survived = formatCoins(input.targetSurvivedCoins);
    const credit = formatCreditStatusSentence(
      survived,
      input.targetPaidCoins,
      input.targetPendingCoins
    );
    messages.push({
      audience: 'PRIVATE',
      role: 'PRIVATE_RECEIPT',
      recipientAccountId: input.targetAccountId,
      text: `§a[Bounty]§r You survived your bounty! Survival award: ${survived} coins. ${credit}`,
      sound: TOWN_REWARD_CHIME,
    });
  } else if (input.survivalForfeited) {
    messages.push({
      audience: 'PRIVATE',
      role: 'PRIVATE_WARNING',
      recipientAccountId: input.targetAccountId,
      text: '§e[Bounty]§r Your bounty expired; the survival award was forfeited due to an earlier non-hunter death.',
    });
  }

  for (const row of input.posterRefunds) {
    const refund = formatCoins(row.refundCoins);
    const splitKind = row.forfeited ? 'full principal refund' : '50% survival split refund';
    const credit = formatCreditStatusSentence(refund, row.paidCoins, row.pendingCoins);
    messages.push({
      audience: 'PRIVATE',
      role: 'PRIVATE_RECEIPT',
      recipientAccountId: row.accountId,
      text: `§a[Bounty]§r Unclaimed bounty on ${target} expired (${splitKind}): ${refund} coins. ${credit}`,
    });
  }

  return {
    dedupeKey: input.eventId ?? `bounty:expiry:${input.targetAccountId}:${input.episode}`,
    messages,
  };
}

// ============================================================================
// 5. Saturday Standings
// ============================================================================

export function formatSaturdayStandingsNotice(input: SaturdayStandingsInput): TownNoticePacket {
  if (input.kind === 'ROSTER_LOCKED') {
    const cutoffClock = formatTownChicagoTime(input.cutoffAtMs, input.nowMs);
    const text = input.weeklyLaunched
      ? `§e[Standings]§r Team rosters are locked until Saturday standings freeze at ${cutoffClock} is verified.`
      : '§e[Standings]§r Team rosters are locked until midnight Chicago.';
    return {
      dedupeKey: input.eventId ?? `standings:lock:${input.weekKey}`,
      messages: [
        {
          audience: 'PUBLIC',
          role: 'PUBLIC_EVENT',
          text,
        },
      ],
    };
  }

  if (input.kind === 'HELD') {
    return {
      dedupeKey: input.eventId ?? `standings:held:${input.weekKey}`,
      messages: [
        {
          audience: 'PUBLIC',
          role: 'PUBLIC_EVENT',
          text: `§e[Standings]§r Saturday standings for week ${input.weekKey} are held for staff review. Team rosters remain locked until verified.`,
        },
      ],
    };
  }

  const wealthList = input.wealthWinners.map((n) => sanitizeTownPlayerName(n, 28));
  const wildList = input.wildernessWinners.map((n) => sanitizeTownPlayerName(n, 28));
  const merchantList = input.topMerchants.map((n) => sanitizeTownPlayerName(n, 28));
  const hunterList = input.topHunters.map((n) => sanitizeTownPlayerName(n, 28));

  const parts: string[] = [];
  if (wealthList.length > 0) {
    const rewardText = input.wealthReward
      ? ` (${formatCoins(input.wealthReward.paid)}c paid${
          input.wealthReward.shortfall > 0
            ? `, ${formatCoins(input.wealthReward.shortfall)}c shortfall`
            : ''
        })`
      : '';
    parts.push(`Wealth Crown: ${joinList(wealthList)}${rewardText}`);
  }
  if (wildList.length > 0) {
    parts.push(`Wilderness Crown: ${joinList(wildList)}`);
  }
  if (merchantList.length > 0) {
    parts.push(`Top Merchant: ${joinList(merchantList)}`);
  }
  if (hunterList.length > 0) {
    parts.push(`Top Hunter: ${joinList(hunterList)}`);
  }
  if (input.charterStatus === 'FUNDED') {
    parts.push('Merchant Charters funded');
  } else if (input.charterStatus === 'PENDING') {
    parts.push('Merchant Charters pending reserve');
  }

  const summary = parts.length > 0 ? parts.join(' · ') : 'No crown winners qualified';
  const privateRecoveries: TownFormattedNotice[] = (input.playerRecoveries ?? []).map((row) => ({
    audience: 'PRIVATE',
    role: 'PRIVATE_RECEIPT',
    recipientAccountId: row.accountId,
    text: `§e[Standings]§r ${sanitizeTownLabel(row.message, 'Account standings recovery details available.', 180)}`,
  }));

  return {
    dedupeKey: input.eventId ?? `standings:frozen:${input.weekKey}`,
    messages: [
      ...privateRecoveries,
      {
        audience: 'PUBLIC',
        role: 'PUBLIC_EVENT',
        text: `§6[Standings]§r Week ${input.weekKey} standings verified and frozen. ${summary}.`,
        sound: TOWN_REWARD_CHIME,
      },
    ],
  };
}

// ============================================================================
// 6. Colosseum Arena Lifecycle & Fighter Notices
// ============================================================================

export function formatColosseumLobbyOpenedNotice(input: ColosseumLobbyOpenedInput): TownNoticePacket {
  const dedupeKey = input.eventId ?? `colosseum:lobby:${input.lobbyGeneration}:OPEN`;
  if (!input.isPublic) {
    // Private invitations become public only when the match starts.
    return { dedupeKey, messages: [] };
  }
  const host = sanitizeTownPlayerName(input.hostName);
  const format = formatArenaLabel(input.kind, input.mode);
  const stakeNote =
    input.kind === 'RANKED' && input.stakeCoins !== null
      ? `${formatCoins(input.stakeCoins)} coins per fighter`
      : 'Free practice';

  return {
    dedupeKey,
    messages: [
      {
        audience: 'PUBLIC',
        role: 'PUBLIC_EVENT',
        text: `§b[Colosseum]§r ${host} opened ${format}. ${stakeNote}. Speak to the Colosseum Attendant NPC at the entrance to join or watch.`,
      },
    ],
  };
}

export function formatColosseumCheckpointNotice(input: ColosseumCheckpointInput): TownNoticePacket {
  const deadlineClock = formatTownChicagoTime(input.admissionDeadlineMs, input.nowMs);
  const messages: TownFormattedNotice[] = [];
  for (const fighter of input.fighters) {
    if (fighter.alreadyAdmitted) {
      // Do not replay checkpoint prompts to already admitted fighters on reconnect.
      continue;
    }
    messages.push({
      audience: 'PRIVATE',
      role: 'PRIVATE_BRIEFING',
      recipientAccountId: fighter.accountId,
      text: `§e[Colosseum]§r Your match is ready. Use the Colosseum entrance checkpoint before the countdown ends (${deadlineClock}).`,
      sound: TOWN_ARENA_PARTICIPANT_CUE,
    });
  }

  return {
    dedupeKey: input.eventId ?? `colosseum:match:${input.matchId}:CHECKPOINT`,
    messages,
  };
}

export function formatColosseumLiveNotice(input: ColosseumLiveInput): TownNoticePacket {
  if (input.phase !== 'ACTIVE') {
    throw new Error(`Colosseum live announcement requires ACTIVE phase, received ${input.phase}`);
  }
  const format = formatArenaLabel(input.kind, input.mode);
  let headline: string;
  if (input.kind === 'FFA' || input.mode === 'ffa') {
    headline = `FFA is live with ${formatCoins(input.fighterCount)} fighters!`;
  } else {
    const sideA = (input.sideANames ?? []).map((n) => sanitizeTownPlayerName(n)).join(' & ') || 'Team A';
    const sideB = (input.sideBNames ?? []).map((n) => sanitizeTownPlayerName(n)).join(' & ') || 'Team B';
    headline = `${format} is live! ${sideA} vs ${sideB}.`;
  }

  return {
    dedupeKey: input.eventId ?? `colosseum:match:${input.matchId}:LIVE`,
    messages: [
      {
        audience: 'PUBLIC',
        role: 'PUBLIC_EVENT',
        text: `§b[Colosseum]§r ${headline} Speak to the Colosseum Attendant NPC at the entrance to watch.`,
      },
    ],
  };
}

export function formatColosseumResultNotice(input: ColosseumResultInput): TownNoticePacket {
  if (!input.settled) {
    throw new Error('Colosseum result announcement requires a verified settled outcome');
  }
  const format = formatArenaLabel(input.kind, input.mode);
  const isFfa = input.kind === 'FFA' || input.mode === 'ffa';

  let publicHeadline: string;
  if (input.outcome === 'DRAW') {
    publicHeadline = isFfa ? 'FFA ended with no winner.' : `${format} ended in a draw.`;
  } else if (isFfa) {
    const winner = sanitizeTownPlayerName(input.winnerNameOrTeam);
    publicHeadline = `${winner} is the last fighter standing!`;
  } else {
    const winner = sanitizeTownPlayerName(input.winnerNameOrTeam, 48);
    publicHeadline = `${winner} won ${format}!`;
  }

  const refundLine =
    input.kind === 'RANKED' && input.rankedRefundConfirmed === true
      ? ' Ranked stakes were refunded.'
      : '';

  const participantReceipts: TownFormattedNotice[] = input.participants.map((p) => {
    if (input.kind === 'RANKED') {
      const purse = formatCoins(p.payoutCoins);
      const fee = p.feeCoins;
      const refund = formatCoins(p.refundCoins);
      const totalCredit = purse + refund;
      const ratingPart =
        p.newRating !== undefined && p.ratingDelta !== undefined
          ? ` Glory Elo: ${p.newRating} (${p.ratingDelta >= 0 ? `+${p.ratingDelta}` : p.ratingDelta}).`
          : '';
      const financePart =
        refund > 0
          ? `Refund: ${refund} coins · Fee: ${fee} coins.`
          : `Purse: ${purse} coins · Fee: ${fee} coins.`;
      const creditPart =
        totalCredit > 0
          ? ` ${formatCreditStatusSentence(totalCredit, p.paidCoins, p.pendingCoins)}`
          : '';
      return {
        audience: 'PRIVATE',
        role: 'PRIVATE_RECEIPT',
        recipientAccountId: p.accountId,
        text: `§b[Colosseum]§r ${format} (${p.outcomeLabel}): ${financePart}${ratingPart}${creditPart}`,
        sound: TOWN_ARENA_PARTICIPANT_CUE,
      };
    }

    return {
      audience: 'PRIVATE',
      role: 'PRIVATE_RECEIPT',
      recipientAccountId: p.accountId,
      text: `§b[Colosseum]§r ${format} (${p.outcomeLabel}). No coins or Glory Elo changed.`,
      sound: TOWN_ARENA_PARTICIPANT_CUE,
    };
  });

  return {
    dedupeKey: input.eventId ?? `colosseum:match:${input.matchId}:RESULT`,
    messages: [
      ...participantReceipts,
      {
        audience: 'PUBLIC',
        role: 'PUBLIC_EVENT',
        text: `§b[Colosseum]§r ${publicHeadline}${refundLine}`,
      },
    ],
  };
}

export function formatColosseumCancelledNotice(input: ColosseumCancelledInput): TownNoticePacket {
  const dedupeKey = input.eventId ?? `colosseum:lobby:${input.lobbyOrMatchId}:CANCELLED`;
  if (!input.previouslyAnnounced) {
    return { dedupeKey, messages: [] };
  }
  const format = formatArenaLabel(input.kind, input.mode);
  const refundSuffix =
    input.kind === 'RANKED' && input.authoritativeRefundVerified === true
      ? ' Ranked stakes were refunded.'
      : '';

  return {
    dedupeKey,
    messages: [
      {
        audience: 'PUBLIC',
        role: 'PUBLIC_EVENT',
        text: `§e[Colosseum]§r ${format} closed before combat.${refundSuffix}`,
      },
    ],
  };
}
