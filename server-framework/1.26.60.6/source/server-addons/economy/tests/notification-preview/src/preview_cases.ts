/**
 * Fixed, immutable sample receipts for the operator-only Preview Town Notifications pack.
 *
 * Calls the actual production presentation formatters from `src/gameplay/town_notice_formatters.ts`
 * in a strictly read-only manner with zero ledger, dynamic-property, world-clock, or economy imports.
 */

import { chicagoCivilToUtcEpoch } from '../../../src/core/lottery_schedule.js';
import {
  formatBountyClaimNotice,
  formatBountyExpiryNotice,
  formatBountyPostedNotice,
  formatColosseumCancelledNotice,
  formatColosseumCheckpointNotice,
  formatColosseumLiveNotice,
  formatColosseumLobbyOpenedNotice,
  formatColosseumResultNotice,
  formatCrownOutbidNotice,
  formatCrownOutcomeNotice,
  formatDailyOutcomeNotice,
  formatDeadlineReminderNotice,
  formatEveningTransitionNotice,
  formatMegaOutcomeNotice,
  formatPhoenixStatusNotice,
  formatSaturdayStandingsNotice,
  formatStreakMilestoneNotice,
  type TownNoticePacket,
} from '../../../src/gameplay/town_notice_formatters.js';

export type PreviewTesterRole = 'PRIMARY' | 'SECONDARY';

export interface PreviewStep {
  readonly label: string;
  readonly packet: TownNoticePacket;
  /** Maps sample account IDs in `packet` to Tester A (`PRIMARY`) or Tester B (`SECONDARY`). */
  readonly roleMap: Readonly<Record<string, PreviewTesterRole>>;
}

export interface PreviewGroup {
  readonly id: string;
  readonly title: string;
  readonly soundSummary: string;
  readonly steps: readonly PreviewStep[];
}

export const SAMPLE_PRIMARY_ACCOUNT = 'sample_tester_a';
export const SAMPLE_SECONDARY_ACCOUNT = 'sample_tester_b';
export const SAMPLE_PRIMARY_NAME = 'Aria';
export const SAMPLE_SECONDARY_NAME = 'Bram';

const DEFAULT_ROLES: Readonly<Record<string, PreviewTesterRole>> = Object.freeze({
  [SAMPLE_PRIMARY_ACCOUNT]: 'PRIMARY',
  [SAMPLE_SECONDARY_ACCOUNT]: 'SECONDARY',
});

// Fixed Chicago sample timestamps (CDT / CST boundary coverage)
const SAMPLE_DAY_CUTOFF = chicagoCivilToUtcEpoch(2026, 10, 29, 22, 0).epochMs;
const SAMPLE_LEGACY_CLOSE = chicagoCivilToUtcEpoch(2026, 10, 29, 21, 30).epochMs;
const SAMPLE_MIDNIGHT = chicagoCivilToUtcEpoch(2026, 10, 30, 0, 0).epochMs;
const SAMPLE_SAT_PEACE = chicagoCivilToUtcEpoch(2026, 10, 31, 22, 0).epochMs;
const SAMPLE_SUN_REOPEN = chicagoCivilToUtcEpoch(2026, 11, 1, 0, 0).epochMs;

export function buildPreviewGroups(): readonly PreviewGroup[] {
  return Object.freeze([
    {
      id: 'deadlines_shared',
      title: 'Gazebo Deadlines — Shared 15m & 1m',
      soundSummary: '15m silent · 1m single quiet chime',
      steps: [
        {
          label: '15-min combined Daily + funded Mega + Crown',
          roleMap: DEFAULT_ROLES,
          packet: formatDeadlineReminderNotice({
            window: '15_MIN',
            nowMs: SAMPLE_DAY_CUTOFF - 15 * 60_000,
            deadlineAtMs: SAMPLE_DAY_CUTOFF,
            daily: { open: true, round: 42, closesAtMs: SAMPLE_DAY_CUTOFF },
            mega: { open: true, funded: true, roundId: 'mega-2026-10-31', closesAtMs: SAMPLE_DAY_CUTOFF },
            crown: { open: true, auctionId: 'crown:cal:7', day: 7, closesAtMs: SAMPLE_DAY_CUTOFF, settlesAtMs: SAMPLE_DAY_CUTOFF },
          }),
        },
        {
          label: '1-min combined with Competitive 10:00 p.m. peace',
          roleMap: DEFAULT_ROLES,
          packet: formatDeadlineReminderNotice({
            window: '1_MIN',
            nowMs: SAMPLE_DAY_CUTOFF - 60_000,
            deadlineAtMs: SAMPLE_DAY_CUTOFF,
            daily: { open: true, round: 42, closesAtMs: SAMPLE_DAY_CUTOFF },
            crown: { open: true, auctionId: 'crown:cal:7', day: 7, closesAtMs: SAMPLE_DAY_CUTOFF, settlesAtMs: SAMPLE_DAY_CUTOFF },
            competitive: { enabled: true, wildernessPeaceAtMs: SAMPLE_DAY_CUTOFF },
          }),
        },
      ],
    },
    {
      id: 'deadlines_legacy_crown',
      title: 'Gazebo Deadlines — Legacy 9:30 p.m. Crown Close vs 10:00 p.m. Settle',
      soundSummary: '15m silent · 1m quiet chime · peace-only 1m chime',
      steps: [
        {
          label: 'Legacy Crown 15-min warning (separate settlement)',
          roleMap: DEFAULT_ROLES,
          packet: formatDeadlineReminderNotice({
            window: '15_MIN',
            nowMs: SAMPLE_LEGACY_CLOSE - 15 * 60_000,
            deadlineAtMs: SAMPLE_LEGACY_CLOSE,
            crown: {
              open: true,
              auctionId: 'crown:legacy:1',
              day: 1,
              lotName: 'Diamond Pickaxe',
              closesAtMs: SAMPLE_LEGACY_CLOSE,
              settlesAtMs: SAMPLE_DAY_CUTOFF,
            },
          }),
        },
        {
          label: 'Legacy Crown 1-min warning',
          roleMap: DEFAULT_ROLES,
          packet: formatDeadlineReminderNotice({
            window: '1_MIN',
            nowMs: SAMPLE_LEGACY_CLOSE - 60_000,
            deadlineAtMs: SAMPLE_LEGACY_CLOSE,
            crown: {
              open: true,
              auctionId: 'crown:legacy:1',
              day: 1,
              lotName: 'Diamond Pickaxe',
              closesAtMs: SAMPLE_LEGACY_CLOSE,
              settlesAtMs: SAMPLE_DAY_CUTOFF,
            },
          }),
        },
        {
          label: 'Wilderness peace 1-min warning (no Gazebo services open)',
          roleMap: DEFAULT_ROLES,
          packet: formatDeadlineReminderNotice({
            window: '1_MIN',
            nowMs: SAMPLE_SAT_PEACE - 60_000,
            deadlineAtMs: SAMPLE_SAT_PEACE,
            competitive: { enabled: true, wildernessPeaceAtMs: SAMPLE_SAT_PEACE },
          }),
        },
      ],
    },
    {
      id: 'wilderness_evening',
      title: 'Wilderness Peace — 9:45 p.m. Pause, 10:00 p.m. Peace & Midnight',
      soundSummary: 'Routine schedule notices silent',
      steps: [
        {
          label: '9:45 p.m. Saturday Competitive warning',
          roleMap: DEFAULT_ROLES,
          packet: formatEveningTransitionNotice({
            kind: 'HUNT_PAUSED_945',
            dateKey: '2026-10-31',
            peaceAtMs: SAMPLE_SAT_PEACE,
            resumesAtMs: SAMPLE_SUN_REOPEN,
            saturday: true,
            weeklyActive: true,
          }),
        },
        {
          label: '10:00 p.m. Wilderness peace (standalone)',
          roleMap: DEFAULT_ROLES,
          packet: formatEveningTransitionNotice({
            kind: 'WILDERNESS_PEACE_1000',
            dateKey: '2026-10-31',
            resumesAtMs: SAMPLE_SUN_REOPEN,
          }),
        },
        {
          label: '10:00 p.m. Wilderness peace combined with cutoffs',
          roleMap: DEFAULT_ROLES,
          packet: formatEveningTransitionNotice({
            kind: 'WILDERNESS_PEACE_1000',
            dateKey: '2026-10-31',
            resumesAtMs: SAMPLE_SUN_REOPEN,
            coincidedCutoffs: ['MEGA', 'CROWN', 'SATURDAY_STANDINGS'],
            eventId: 'preview:evening:combined_peace',
          }),
        },
        {
          label: '00:00 Midnight reopening',
          roleMap: DEFAULT_ROLES,
          packet: formatEveningTransitionNotice({
            kind: 'WILDERNESS_REOPEN_0000',
            dateKey: '2026-11-01',
            competitive: true,
            dailyReopens: true,
            megaOpens: true,
            crownDay: 8,
            crownLotName: 'Gold Reserve',
          }),
        },
      ],
    },
    {
      id: 'lottery_outcomes',
      title: 'Daily & Mega Lottery Outcomes',
      soundSummary: 'Winner chimes once · rollover/refund/skip silent',
      steps: [
        {
          label: 'Daily Lottery winner with partial pending credit',
          roleMap: DEFAULT_ROLES,
          packet: formatDailyOutcomeNotice({
            outcome: 'WON',
            round: 42,
            winnerAccountId: SAMPLE_PRIMARY_ACCOUNT,
            winnerName: SAMPLE_PRIMARY_NAME,
            prizeCoins: 100,
            paidCoins: 65,
            pendingCoins: 35,
          }),
        },
        {
          label: 'Daily Lottery rollover (no quorum)',
          roleMap: DEFAULT_ROLES,
          packet: formatDailyOutcomeNotice({
            outcome: 'ROLLOVER',
            round: 43,
            potCoins: 90,
            reason: 'NO_QUORUM',
            nextDrawAtMs: SAMPLE_DAY_CUTOFF + 86_400_000,
            nowMs: SAMPLE_DAY_CUTOFF,
          }),
        },
        {
          label: 'Mega Lottery winner (200c) with pending credit',
          roleMap: DEFAULT_ROLES,
          packet: formatMegaOutcomeNotice({
            outcome: 'WON',
            roundId: 'mega-2026-10-31',
            winnerAccountId: SAMPLE_PRIMARY_ACCOUNT,
            winnerName: SAMPLE_PRIMARY_NAME,
            prizeCoins: 200,
            paidCoins: 120,
            pendingCoins: 80,
          }),
        },
        {
          label: 'Mega Lottery cancelled (< 3 buyers, 100% refund)',
          roleMap: DEFAULT_ROLES,
          packet: formatMegaOutcomeNotice({
            outcome: 'CANCELLED_REFUND',
            roundId: 'mega-2026-10-24',
            reason: 'NO_QUORUM',
            buyerCount: 2,
            quorumRequired: 3,
            refundedBuyers: [
              { accountId: SAMPLE_SECONDARY_ACCOUNT, refundCoins: 30, paidCoins: 10, pendingCoins: 20 },
            ],
          }),
        },
        {
          label: 'Mega Lottery skipped (missed Saturday 12:00 p.m. funding)',
          roleMap: DEFAULT_ROLES,
          packet: formatMegaOutcomeNotice({
            outcome: 'SKIPPED_UNFUNDED',
            roundId: 'mega-2026-10-17',
            requiredCoins: 200,
            availableCoins: 140,
          }),
        },
      ],
    },
    {
      id: 'crown_outcomes',
      title: 'Crown Auction — Close, Settle Collection & Private Outbid',
      soundSummary: 'Settled lot chimes once · close/no-bids/outbid silent',
      steps: [
        {
          label: 'Legacy 9:30 p.m. bidding closed awaiting 10:00 p.m. settlement',
          roleMap: DEFAULT_ROLES,
          packet: formatCrownOutcomeNotice({
            outcome: 'BIDDING_CLOSED_AWAITING_SETTLEMENT',
            auctionId: 'crown:legacy:1',
            day: 1,
            lotName: 'Diamond Pickaxe',
            currentBidCoins: 55,
            highBidderName: SAMPLE_PRIMARY_NAME,
            settlesAtMs: SAMPLE_DAY_CUTOFF,
            nowMs: SAMPLE_LEGACY_CLOSE,
          }),
        },
        {
          label: 'Settled winner private collection prompt + public outcome',
          roleMap: DEFAULT_ROLES,
          packet: formatCrownOutcomeNotice({
            outcome: 'SETTLED',
            auctionId: 'crown:cal:2',
            day: 2,
            lotName: 'Master Angler’s Rod',
            winnerAccountId: SAMPLE_PRIMARY_ACCOUNT,
            winnerName: SAMPLE_PRIMARY_NAME,
            winningBidCoins: 80,
          }),
        },
        {
          label: 'Closed with no bids',
          roleMap: DEFAULT_ROLES,
          packet: formatCrownOutcomeNotice({
            outcome: 'NO_BIDS',
            auctionId: 'crown:cal:4',
            day: 4,
            lotName: 'Private Vault',
          }),
        },
        {
          label: 'Private outbid to Tester B (pending account capacity)',
          roleMap: DEFAULT_ROLES,
          packet: formatCrownOutbidNotice({
            auctionId: 'crown:cal:2',
            day: 2,
            lotName: 'Master Angler’s Rod',
            outbidAccountId: SAMPLE_SECONDARY_ACCOUNT,
            previousBidCoins: 70,
            newHighBidCoins: 80,
            escrowDisposition: 'PENDING_CAPACITY',
            refundedCoins: 0,
            pendingCoins: 70,
            closesAtMs: SAMPLE_DAY_CUTOFF,
            nowMs: SAMPLE_DAY_CUTOFF - 3_600_000,
          }),
        },
      ],
    },
    {
      id: 'streaks_3_4',
      title: 'Streaks 3 & 4 — Wind Trail & Rampage Proximity',
      soundSummary: '3-kill private unlock chime only · info & 4-kill silent',
      steps: [
        {
          label: '3-kill Wind Trail (private -> public -> muted info)',
          roleMap: DEFAULT_ROLES,
          packet: formatStreakMilestoneNotice({
            milestone: 3,
            accountId: SAMPLE_PRIMARY_ACCOUNT,
            playerName: SAMPLE_PRIMARY_NAME,
          }),
        },
        {
          label: '4-kill private proximity warning',
          roleMap: DEFAULT_ROLES,
          packet: formatStreakMilestoneNotice({
            milestone: 4,
            accountId: SAMPLE_PRIMARY_ACCOUNT,
          }),
        },
      ],
    },
    {
      id: 'streak_5_rampage',
      title: 'Streak 5 — Rampage (Funded, Paused & Unfunded)',
      soundSummary: 'Private unlock chime · public & info silent',
      steps: [
        {
          label: '5-kill Rampage (50c funded & huntable)',
          roleMap: DEFAULT_ROLES,
          packet: formatStreakMilestoneNotice({
            milestone: 5,
            accountId: SAMPLE_PRIMARY_ACCOUNT,
            playerName: SAMPLE_PRIMARY_NAME,
            civicBountyFunded: true,
            civicBountyCoins: 50,
            huntPaused: false,
            eventId: 'preview:streak:5:funded_50',
          }),
        },
        {
          label: '5-kill Rampage (25c funded while hunting paused)',
          roleMap: DEFAULT_ROLES,
          packet: formatStreakMilestoneNotice({
            milestone: 5,
            accountId: SAMPLE_PRIMARY_ACCOUNT,
            playerName: SAMPLE_PRIMARY_NAME,
            civicBountyFunded: true,
            civicBountyCoins: 25,
            huntPaused: true,
            resumesAtMs: SAMPLE_MIDNIGHT,
            nowMs: SAMPLE_LEGACY_CLOSE + 20 * 60_000,
            eventId: 'preview:streak:5:funded_paused',
          }),
        },
        {
          label: '5-kill Rampage (unfunded — no civic bounty)',
          roleMap: DEFAULT_ROLES,
          packet: formatStreakMilestoneNotice({
            milestone: 5,
            accountId: SAMPLE_PRIMARY_ACCOUNT,
            playerName: SAMPLE_PRIMARY_NAME,
            civicBountyFunded: false,
            civicBountyCoins: 0,
            huntPaused: false,
            eventId: 'preview:streak:5:unfunded',
          }),
        },
      ],
    },
    {
      id: 'streak_7_phoenix',
      title: 'Streak 7 & Phoenix Defiance (Ready / Spent / Restart)',
      soundSummary: 'Thunderclap & Phoenix used chime privately · public silent',
      steps: [
        {
          label: '7-kill Thunderclap with Phoenix armed',
          roleMap: DEFAULT_ROLES,
          packet: formatStreakMilestoneNotice({
            milestone: 7,
            accountId: SAMPLE_PRIMARY_ACCOUNT,
            playerName: SAMPLE_PRIMARY_NAME,
            phoenixArmed: true,
            eventId: 'preview:streak:7:armed',
          }),
        },
        {
          label: '7-kill Thunderclap without Phoenix armed yet',
          roleMap: DEFAULT_ROLES,
          packet: formatStreakMilestoneNotice({
            milestone: 7,
            accountId: SAMPLE_PRIMARY_ACCOUNT,
            playerName: SAMPLE_PRIMARY_NAME,
            phoenixArmed: false,
            eventId: 'preview:streak:7:unarmed',
          }),
        },
        {
          label: 'Phoenix Defiance charge spent (fatal hit intercepted)',
          roleMap: DEFAULT_ROLES,
          packet: formatPhoenixStatusNotice({
            status: 'USED',
            accountId: SAMPLE_PRIMARY_ACCOUNT,
            leaseId: 1,
          }),
        },
        {
          label: 'Phoenix Defiance uncertain restart notice',
          roleMap: DEFAULT_ROLES,
          packet: formatPhoenixStatusNotice({
            status: 'UNCERTAIN_RESTART',
            accountId: SAMPLE_PRIMARY_ACCOUNT,
            leaseId: 2,
          }),
        },
      ],
    },
    {
      id: 'streaks_9_10',
      title: 'Streaks 9 & 10 — Ascension (200c + Bounty + Pending vs 100c)',
      soundSummary: '9-kill silent · Ascension public reward chime · info silent',
      steps: [
        {
          label: '9-kill private proximity warning',
          roleMap: DEFAULT_ROLES,
          packet: formatStreakMilestoneNotice({
            milestone: 9,
            accountId: SAMPLE_PRIMARY_ACCOUNT,
          }),
        },
        {
          label: '10-kill Ascension (200c + 75c bounty swept + pending credit)',
          roleMap: DEFAULT_ROLES,
          packet: formatStreakMilestoneNotice({
            milestone: 10,
            accountId: SAMPLE_PRIMARY_ACCOUNT,
            playerName: SAMPLE_PRIMARY_NAME,
            funded: true,
            treasuryPrizeCoins: 200,
            sweptBountyCoins: 75,
            totalAwardCoins: 275,
            paidCoins: 200,
            pendingCoins: 75,
            bestStreak: 10,
            careerKills: 31,
            eventId: 'preview:streak:10:funded_200',
          }),
        },
        {
          label: '10-kill Ascension (saved 100-coin cycle wording)',
          roleMap: DEFAULT_ROLES,
          packet: formatStreakMilestoneNotice({
            milestone: 10,
            accountId: SAMPLE_PRIMARY_ACCOUNT,
            playerName: SAMPLE_PRIMARY_NAME,
            funded: true,
            treasuryPrizeCoins: 100,
            sweptBountyCoins: 0,
            totalAwardCoins: 100,
            paidCoins: 100,
            pendingCoins: 0,
            bestStreak: 10,
            careerKills: 18,
            eventId: 'preview:streak:10:saved_100',
          }),
        },
      ],
    },
    {
      id: 'bounties_lifecycle',
      title: 'Bounties — Post, Contribution, Stopped-Streak Claim & Expiry',
      soundSummary: 'Post/contrib silent · claim & survival chime once',
      steps: [
        {
          label: 'New bounty episode (Poster=A, Target=B, hunting paused)',
          roleMap: DEFAULT_ROLES,
          packet: formatBountyPostedNotice({
            kind: 'NEW_EPISODE',
            episode: 4,
            contributionId: 'b_1',
            posterAccountId: SAMPLE_PRIMARY_ACCOUNT,
            targetAccountId: SAMPLE_SECONDARY_ACCOUNT,
            targetName: SAMPLE_SECONDARY_NAME,
            amountCoins: 30,
            totalPoolCoins: 30,
            feeCoins: 3,
            expiresAtMs: SAMPLE_LEGACY_CLOSE,
            huntPaused: true,
            resumesAtMs: SAMPLE_MIDNIGHT,
            nowMs: SAMPLE_LEGACY_CLOSE + 20 * 60_000,
          }),
        },
        {
          label: 'Later contribution (private receipts only, no public repeat)',
          roleMap: DEFAULT_ROLES,
          packet: formatBountyPostedNotice({
            kind: 'CONTRIBUTION',
            episode: 4,
            contributionId: 'b_2',
            posterAccountId: SAMPLE_PRIMARY_ACCOUNT,
            targetAccountId: SAMPLE_SECONDARY_ACCOUNT,
            targetName: SAMPLE_SECONDARY_NAME,
            amountCoins: 20,
            totalPoolCoins: 50,
            feeCoins: 2,
            expiresAtMs: SAMPLE_LEGACY_CLOSE,
            huntPaused: false,
          }),
        },
        {
          label: 'Verified bounty claim ending a 7-kill Thunderclap streak',
          roleMap: DEFAULT_ROLES,
          packet: formatBountyClaimNotice({
            hunterAccountId: SAMPLE_PRIMARY_ACCOUNT,
            hunterName: SAMPLE_PRIMARY_NAME,
            targetAccountId: SAMPLE_SECONDARY_ACCOUNT,
            targetName: SAMPLE_SECONDARY_NAME,
            amountCoins: 100,
            paidCoins: 60,
            pendingCoins: 40,
            stoppedStreak: 7,
          }),
        },
        {
          label: 'Bounty expiry (surviving target=B + poster=A 50% refund)',
          roleMap: DEFAULT_ROLES,
          packet: formatBountyExpiryNotice({
            episode: 5,
            targetAccountId: SAMPLE_SECONDARY_ACCOUNT,
            targetName: SAMPLE_SECONDARY_NAME,
            targetSurvivedCoins: 75,
            targetPaidCoins: 50,
            targetPendingCoins: 25,
            survivalForfeited: false,
            posterRefunds: [
              {
                accountId: SAMPLE_PRIMARY_ACCOUNT,
                refundCoins: 25,
                paidCoins: 25,
                pendingCoins: 0,
                forfeited: false,
              },
            ],
          }),
        },
      ],
    },
    {
      id: 'saturday_standings',
      title: 'Saturday Standings — Lock, Frozen Winners & Held Review',
      soundSummary: 'Lock & held silent · frozen standings chime once',
      steps: [
        {
          label: 'Roster lock announcement',
          roleMap: DEFAULT_ROLES,
          packet: formatSaturdayStandingsNotice({
            kind: 'ROSTER_LOCKED',
            weekKey: '2026-10-25',
            weeklyLaunched: true,
            cutoffAtMs: SAMPLE_SAT_PEACE,
            nowMs: SAMPLE_SAT_PEACE - 15 * 60_000,
          }),
        },
        {
          label: 'Frozen standings with private recovery notice to Tester A',
          roleMap: DEFAULT_ROLES,
          packet: formatSaturdayStandingsNotice({
            kind: 'FROZEN',
            weekKey: '2026-10-25',
            wealthWinners: ['Crown Guild'],
            wildernessWinners: ['Nightwatch'],
            topMerchants: [SAMPLE_PRIMARY_NAME],
            topHunters: [SAMPLE_SECONDARY_NAME],
            wealthReward: { due: 120, paid: 100, shortfall: 20 },
            charterStatus: 'FUNDED',
            playerRecoveries: [
              {
                accountId: SAMPLE_PRIMARY_ACCOUNT,
                message: 'Tax-exempt entitlement active until next Saturday cutoff; 12c charter rebate pending.',
              },
            ],
          }),
        },
        {
          label: 'Held for staff review (roster remains locked)',
          roleMap: DEFAULT_ROLES,
          packet: formatSaturdayStandingsNotice({
            kind: 'HELD',
            weekKey: '2026-11-01',
          }),
        },
      ],
    },
    {
      id: 'colosseum_lifecycle',
      title: 'Colosseum — Lobby, Checkpoint, Live, Results & Cancel',
      soundSummary: 'Public arena chat silent · participant cues only',
      steps: [
        {
          label: 'Public Ranked 1v1 lobby opened',
          roleMap: DEFAULT_ROLES,
          packet: formatColosseumLobbyOpenedNotice({
            lobbyGeneration: 21,
            isPublic: true,
            kind: 'RANKED',
            mode: '1v1',
            stakeCoins: 25,
            hostName: SAMPLE_PRIMARY_NAME,
          }),
        },
        {
          label: 'Private entrance checkpoint prompt (participant cue)',
          roleMap: DEFAULT_ROLES,
          packet: formatColosseumCheckpointNotice({
            matchId: 'arena_21',
            admissionDeadlineMs: SAMPLE_DAY_CUTOFF - 10 * 60_000,
            nowMs: SAMPLE_DAY_CUTOFF - 11 * 60_000,
            fighters: [
              { accountId: SAMPLE_PRIMARY_ACCOUNT, alreadyAdmitted: false },
              { accountId: SAMPLE_SECONDARY_ACCOUNT, alreadyAdmitted: true },
            ],
          }),
        },
        {
          label: 'FFA live combat start (count only, public chat silent)',
          roleMap: DEFAULT_ROLES,
          packet: formatColosseumLiveNotice({
            matchId: 'arena_22',
            phase: 'ACTIVE',
            kind: 'FFA',
            mode: 'ffa',
            fighterCount: 6,
          }),
        },
        {
          label: 'Ranked 1v1 draw with confirmed refund + private Elo/pending receipts',
          roleMap: DEFAULT_ROLES,
          packet: formatColosseumResultNotice({
            matchId: 'arena_21',
            settled: true,
            kind: 'RANKED',
            mode: '1v1',
            outcome: 'DRAW',
            rankedRefundConfirmed: true,
            participants: [
              {
                accountId: SAMPLE_PRIMARY_ACCOUNT,
                payoutCoins: 0,
                refundCoins: 25,
                feeCoins: 0,
                paidCoins: 15,
                pendingCoins: 10,
                initialRating: 1040,
                newRating: 1040,
                ratingDelta: 0,
                outcomeLabel: 'DRAW',
              },
              {
                accountId: SAMPLE_SECONDARY_ACCOUNT,
                payoutCoins: 0,
                refundCoins: 25,
                feeCoins: 0,
                paidCoins: 25,
                pendingCoins: 0,
                initialRating: 1012,
                newRating: 1012,
                ratingDelta: 0,
                outcomeLabel: 'DRAW',
              },
            ],
          }),
        },
        {
          label: 'FFA last fighter standing',
          roleMap: DEFAULT_ROLES,
          packet: formatColosseumResultNotice({
            matchId: 'arena_22',
            settled: true,
            kind: 'FFA',
            mode: 'ffa',
            outcome: 'DECISIVE',
            winnerNameOrTeam: SAMPLE_PRIMARY_NAME,
            participants: [
              {
                accountId: SAMPLE_PRIMARY_ACCOUNT,
                payoutCoins: 0,
                refundCoins: 0,
                feeCoins: 0,
                paidCoins: 0,
                pendingCoins: 0,
                outcomeLabel: 'WON',
              },
            ],
          }),
        },
        {
          label: 'Pre-combat Ranked cancellation (authoritative refund verified)',
          roleMap: DEFAULT_ROLES,
          packet: formatColosseumCancelledNotice({
            lobbyOrMatchId: 'arena_23',
            kind: 'RANKED',
            mode: '2v2',
            previouslyAnnounced: true,
            authoritativeRefundVerified: true,
          }),
        },
        {
          label: 'Pre-combat Casual cancellation (no refund line)',
          roleMap: DEFAULT_ROLES,
          packet: formatColosseumCancelledNotice({
            lobbyOrMatchId: 'arena_24',
            kind: 'CASUAL',
            mode: '1v1',
            previouslyAnnounced: true,
            authoritativeRefundVerified: false,
          }),
        },
      ],
    },
  ]);
}
