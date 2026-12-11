import { buildConfirm, showConfirm, showMenu, tone, type ConfirmSpec, type MenuButton } from './ui/menu.js';
/**
 * Central Bank & Player Economy — Combat & Wager UI Modal Forms
 *
 * Implements:
 * 1. Colosseum Duel Modal Forms:
 *    - Mode selection ('1v1' or '2v2').
 *    - Stake tiers (5, 10, or 25 coins).
 *    - Transparent fee & purse display:
 *      1v1: 5c -> Pot 10c, Fee 1c, Winner 9c.
 *           10c -> Pot 20c, Fee 2c, Winner 18c.
 *           25c -> Pot 50c, Fee 5c, Winner 45c.
 *      2v2: 5c -> Pot 20c, Fee 2c, Team Purse 18c (9c each).
 *           10c -> Pot 40c, Fee 4c, Team Purse 36c (18c each).
 *           25c -> Pot 100c, Fee 10c, Team Purse 90c (45c each).
 *      Clear rules disclaimer: "Real deaths. Your remaining items stay in your owner-only gravestone. Arena XP is preserved. Respawn at the entrance, collect your items, and restore your previous home spawn. Eliminated fighters cannot rejoin."
 * 2. Bounty Board Modal Forms:
 *    - View Active Bounties list: target name, current streak, civic bounty (50c),
 *      player pool (up to 50c), total jackpot (up to 100c), expiry time.
 *    - Post Bounty: Select target, amount (10, 20, 30, 40, or 50 coins).
 *      Transparent 10% fee breakdown (e.g. "Post 20c: Costs 22c total [20c reward + 2c fee]").
 *      Rejects if player pool would exceed 50c.
 *    - 4-Hour Cancellation: Poster can view own posted bounties and cancel if 4 hours have elapsed
 *      (refunds principal, retains fee).
 *    - Purchase Tracking Compass: 2 coins (date-aware fee routing).
 * 3. Mega Lottery UI:
 *    - Purchase 10c tickets (max 3/account/round).
 *    - View current Saturday 22:00 pot (200c), distinct buyer count, quorum status (min 3 buyers).
 */

import type { Player } from "@minecraft/server";
import {
  ActionFormData,
  FormCancelationReason,
  ModalFormData,
  MessageFormData,
  type ActionFormResponse,
  type ModalFormResponse,
  type MessageFormResponse,
} from "@minecraft/server-ui";
import { SessionManager } from "./validation.js";
import { sanitizePlayerDisplayName } from "./slayer_standings.js";
import { isSaturdayInChicago } from "../core/royal_treasury.js";
import {
  CIVIC_BOUNTY_AMOUNT,
  MAX_PLAYER_POOL,
  MAX_TOTAL_BOUNTY,
  POSTING_FEE_PERCENT,
  CANCELLATION_LOCK_DURATION_MS,
  VALID_PLAYER_CONTRIBUTION_AMOUNTS,
  calculatePostingFee,
  isValidBountyAmount,
  type BountyContract,
  type BountyContribution,
  type ValidBountyAmount,
} from "../core/bounty_engine.js";
import {
  VALID_MODES,
  VALID_STAKE_TIERS,
  HOUSE_FEE_PERCENT,
  STARTING_GLORY_ELO,
  GLORY_ELO_FLOOR,
  GLORY_ELO_K_FACTOR,
  MAX_MATCH_DURATION_MS,
  getWagerEconomics,
  calculateDecisiveEloDelta,
  isValidStakeTier,
  type ColosseumMode,
  type StakeTier,
  type WagerEconomics,
} from "../core/colosseum_engine.js";
import { LOBBY_MS } from "../core/combat_services.js";
import { formatClock } from "./colosseum_timer.js";
import {
  dayOfWeek,
  LOTTERY_TIMEZONE,
  utcEpochToChicagoCivil,
} from "../core/lottery_schedule.js";
import {
  computeMegaRoundSchedule,
  MEGA_DRAW_TARGET_HOUR,
  MEGA_DRAW_TARGET_MINUTE,
  MEGA_FUNDING_DEADLINE_HOUR,
  MEGA_FUNDING_DEADLINE_MINUTE,
  MEGA_PRIZE_COINS,
  MEGA_TICKET_PRICE_COINS,
  MEGA_MAX_TICKETS_PER_ACCOUNT,
  MEGA_QUORUM_ACCOUNTS,
  SATURDAY_DAY_OF_WEEK,
  type MegaRoundState,
} from "../core/mega_lottery.js";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const hhmm = (hour: number, minute: number) => `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
const MEGA_DRAW_DAY = WEEKDAYS[SATURDAY_DAY_OF_WEEK];
const MEGA_DRAW_CLOCK = hhmm(MEGA_DRAW_TARGET_HOUR, MEGA_DRAW_TARGET_MINUTE);
const MEGA_SCHEDULE_REF_EPOCH_MS = Date.UTC(2026, 0, 7, 18, 0, 0);

// ============================================================================
// Authoritative Constants
// ============================================================================

export const COLOSSEUM_RULES_DISCLAIMER =
  "Real deaths. Your remaining items stay in your owner-only gravestone. Arena XP is preserved. Respawn at the entrance, collect your items, and restore your previous home spawn. Eliminated fighters cannot rejoin.";

export const TRACKING_COMPASS_COST = 2;
export const TRACKING_COMPASS_ITEM_ID = "minecraft:compass";

// ============================================================================
// Domain Types & Interfaces
// ============================================================================

export interface ColosseumWagerBreakdown {
  readonly mode: ColosseumMode;
  readonly stakeTier: StakeTier;
  readonly totalPlayers: number;
  readonly totalPot: number;
  readonly fee: number;
  readonly perPlayerFee: number;
  readonly winnerPayout: number;
  readonly teamPurse?: number;
  readonly perPlayerShare?: number;
  readonly soloClutchPurse?: number;
  readonly rulesDisclaimer: string;
  readonly displayText: string;
}

export interface ColosseumViewerStats {
  /** Live Glory Elo rating when supplied; omit if unavailable (never guessed). */
  readonly elo?: number;
  readonly wins?: number;
  readonly losses?: number;
  readonly draws?: number;
  /** Current available coin balance when supplied. */
  readonly balance?: number;
}

export interface ColosseumJoinQuote {
  readonly mode: ColosseumMode;
  readonly stakeTier: StakeTier;
  /** Live available balance at quote time (undefined when unavailable). */
  readonly balance?: number;
  /** Whether joining is currently available/eligible (defaults true when omitted). */
  readonly available?: boolean;
  /** Reason shown when available === false. */
  readonly unavailableReason?: string;
  /** Caller's live Glory Elo when supplied. */
  readonly viewerElo?: number;
  /** Freshly known opponent (1v1) or opponent team average (2v2) Elo; undefined otherwise. */
  readonly opponentElo?: number;
  /** Optional display label for the known opponent (e.g. host name). */
  readonly opponentLabel?: string;
  /** Optional lobby/quote snapshot id used to detect stale quotes after awaiting UI. */
  readonly lobbyId?: string;
}

export type ColosseumQuoteProvider = (
  mode: ColosseumMode,
  stakeTier: StakeTier
) => ColosseumJoinQuote | undefined | Promise<ColosseumJoinQuote | undefined>;

export interface ColosseumAuditedResult {
  readonly matchId?: string;
  readonly label: string;
  readonly kind?: "RANKED" | "CASUAL" | "FFA";
  readonly outcomeText: string;
  readonly participants?: readonly string[];
  readonly settledAtMs?: number;
  readonly stake?: number | null;
  readonly payout?: number;
  readonly eloDelta?: number;
}

export interface ColosseumMainMenuOptions {
  readonly balance?: number;
  readonly viewer?: ColosseumViewerStats | (() => ColosseumViewerStats | undefined);
  readonly valid?: () => boolean;
  readonly quote?: ColosseumQuoteProvider;
  readonly onQueue?: (mode: ColosseumMode, stakeTier: StakeTier) => void | Promise<void>;
  readonly leaderboard?: () => void | Promise<void>;
  readonly openResults?: () => void | Promise<void>;
  readonly auditedResults?:
    | readonly ColosseumAuditedResult[]
    | (() => readonly ColosseumAuditedResult[] | undefined);
  readonly exit?: "back" | "close";
  readonly onBack?: () => void | Promise<void>;
}

export interface BountyFeeBreakdown {
  readonly principal: number;
  readonly fee: number;
  readonly totalCost: number;
  readonly displayText: string;
}

export interface BountyPostValidation {
  readonly valid: boolean;
  readonly error?: string;
  readonly remainingAllowed?: number;
}

export interface CancellationEligibility {
  readonly eligible: boolean;
  readonly remainingMs: number;
  readonly displayText: string;
}

export interface TrackingCompassDetails {
  readonly cost: number;
  readonly feeDestination: "Royal Treasury" | "Daily Lottery";
  readonly isSaturday: boolean;
  readonly displayText: string;
}

export interface MegaLotteryViewDetails {
  readonly pot: number;
  readonly ticketPrice: number;
  readonly distinctBuyerCount: number;
  readonly quorumMin: number;
  readonly quorumMet: boolean;
  readonly quorumStatusText: string;
  readonly userTickets: number;
  readonly maxTickets: number;
  readonly remainingAllowed: number;
  readonly drawScheduleText: string;
}

export interface BountyBoardContext {
  readonly activeContracts: readonly BountyContract[];
  readonly playerContributions?: readonly BountyContribution[];
  readonly playerBalance?: number;
  readonly onlineWantedPlayers?: readonly string[];
  readonly onPostBounty?: (target: string, amount: ValidBountyAmount) => Promise<{ success: boolean; error?: string }>;
  readonly onCancelContribution?: (contributionId: string) => Promise<{ success: boolean; refundAmount?: number; error?: string }>;
  readonly onPurchaseCompass?: () => Promise<{ success: boolean; error?: string }>;
}

export interface MegaLotteryUIContext {
  readonly roundState?: MegaRoundState;
  readonly userTickets: number;
  readonly playerBalance?: number;
  readonly exit?: "back" | "close";
  readonly onBuyTickets?: (count: number) => Promise<{ success: boolean; error?: string }>;
}

// ============================================================================
// Colosseum Duel Calculations & UI
// ============================================================================

export function formatCoinsExact(amount: number): string {
  return Number.isInteger(amount) ? String(amount) : amount.toFixed(1);
}

/** Per-player fee: 10% of pot divided by entrants (exact 0.5, 1, or 2.5). */
export function formatPerPlayerFeeCoins(mode: ColosseumMode, stakeTier: StakeTier): string {
  const econ = getWagerEconomics(mode, stakeTier);
  return formatCoinsExact(econ.houseFee / econ.totalPlayers);
}

export function resolveColosseumViewer(
  viewer?: ColosseumViewerStats | (() => ColosseumViewerStats | undefined)
): ColosseumViewerStats | undefined {
  if (!viewer) return undefined;
  return typeof viewer === "function" ? viewer() : viewer;
}

export function formatViewerGloryLine(viewer?: ColosseumViewerStats): string | undefined {
  if (!viewer) return undefined;
  const parts: string[] = [];
  if (typeof viewer.elo === "number" && Number.isFinite(viewer.elo)) {
    parts.push(`Glory Elo: §6${Math.round(viewer.elo)}§r`);
  }
  if (
    viewer.wins !== undefined ||
    viewer.losses !== undefined ||
    viewer.draws !== undefined
  ) {
    const w = Math.max(0, Math.floor(viewer.wins ?? 0));
    const l = Math.max(0, Math.floor(viewer.losses ?? 0));
    const d = Math.max(0, Math.floor(viewer.draws ?? 0));
    parts.push(`Record: §a${w}W§7-§c${l}L§7-§e${d}D§r`);
  }
  return parts.length > 0 ? parts.join(" §7| ") : undefined;
}

/**
 * Formats Elo preview using calculateDecisiveEloDelta and GLORY_ELO_FLOOR.
 * Uses known opponent rating only when freshly known; otherwise labels an equal-rating example.
 */
export function buildRankedEloPreviewLine(
  viewerElo?: number,
  opponentElo?: number,
  opponentLabel?: string
): string {
  const hasViewer = typeof viewerElo === "number" && Number.isFinite(viewerElo);
  const hasOpponent = typeof opponentElo === "number" && Number.isFinite(opponentElo);

  if (hasViewer && hasOpponent) {
    const myElo = Math.max(GLORY_ELO_FLOOR, Math.round(viewerElo));
    const oppElo = Math.max(GLORY_ELO_FLOOR, Math.round(opponentElo));
    const winDelta = calculateDecisiveEloDelta(myElo, oppElo);
    const rawLossDelta = calculateDecisiveEloDelta(oppElo, myElo);
    const afterLoss = Math.max(GLORY_ELO_FLOOR, myElo - rawLossDelta);
    const lossDrop = myElo - afterLoss;
    const who = opponentLabel ? sanitizePlayerDisplayName(opponentLabel) : "opponent";
    return `Elo preview (your ${myElo} vs ${who} ${oppElo}): Win +${winDelta} (${myElo + winDelta}) / Loss -${lossDrop} (${afterLoss}) · Draw 0`;
  }

  if (hasViewer) {
    const myElo = Math.max(GLORY_ELO_FLOOR, Math.round(viewerElo));
    const eqDelta = calculateDecisiveEloDelta(myElo, myElo);
    const afterLoss = Math.max(GLORY_ELO_FLOOR, myElo - eqDelta);
    const lossDrop = myElo - afterLoss;
    return `Elo preview (equal-rating example at your ${myElo}): Win +${eqDelta} (${myElo + eqDelta}) / Loss -${lossDrop} (${afterLoss}) · Draw 0`;
  }

  const baseDelta = calculateDecisiveEloDelta(STARTING_GLORY_ELO, STARTING_GLORY_ELO);
  return `Your Elo: Unavailable · Equal-rating example (${STARTING_GLORY_ELO} vs ${STARTING_GLORY_ELO}): Win +${baseDelta} / Loss -${baseDelta} · Draw 0`;
}

export function buildRankedQuoteConfirmSpec(quote: ColosseumJoinQuote): ConfirmSpec {
  const econ = getWagerEconomics(quote.mode, quote.stakeTier);
  const perPlayerFee = formatCoinsExact(econ.houseFee / econ.totalPlayers);
  const timeoutClock = formatClock(MAX_MATCH_DURATION_MS);
  const timeoutMinutes = Math.round(MAX_MATCH_DURATION_MS / 60_000);
  const balanceLines =
    quote.balance !== undefined
      ? [
          `Available balance: ${quote.balance.toLocaleString()} coins`,
          `Remaining after stake: ${(quote.balance - quote.stakeTier).toLocaleString()} coins`,
        ]
      : ["Available balance: Unavailable"];
  const payoutLine =
    quote.mode === "1v1"
      ? `Winner payout: ${econ.normalPerWinnerPayout} coins (from ${econ.totalPot}c pot)`
      : `Winning payout share: ${econ.normalPerWinnerPayout} coins each (${econ.netPurse}c team purse; ${econ.soloClutchPayout}c solo clutch)`;

  return {
    area: "Colosseum",
    screen: `Confirm Ranked ${quote.mode}`,
    theme: "arena",
    lines: [
      `Mode: Ranked ${quote.mode} (${econ.totalPlayers} fighters) · Stake: ${quote.stakeTier} coins`,
      ...balanceLines,
      `Per-player fee: ${perPlayerFee}c (${HOUSE_FEE_PERCENT}% of ${econ.totalPot}c pot = ${econ.houseFee}c; included in pot, no separate debit)`,
      payoutLine,
      buildRankedEloPreviewLine(quote.viewerElo, quote.opponentElo, quote.opponentLabel),
      `Timeout (${timeoutClock} / ${timeoutMinutes} min): draw with 100% stake refund, 0 fee, 0 Elo.`,
      COLOSSEUM_RULES_DISCLAIMER,
    ],
    confirmLabel: `Stake ${quote.stakeTier}c & join ${quote.mode}`,
    cancelLabel: "Cancel",
  };
}

function quotesMatch(a: ColosseumJoinQuote, b: ColosseumJoinQuote): boolean {
  return (
    a.mode === b.mode &&
    a.stakeTier === b.stakeTier &&
    a.balance === b.balance &&
    a.viewerElo === b.viewerElo &&
    a.opponentElo === b.opponentElo &&
    a.lobbyId === b.lobbyId
  );
}

export type ExplicitConfirmResult = "confirmed" | "cancelled" | "closed" | "busy";

/**
 * Shows a stock MessageForm confirmation via buildConfirm() and distinguishes
 * explicit Cancel (button2) from native X/close and UserBusy.
 */
export async function showConfirmWithClose(
  player: Player,
  spec: ConfirmSpec
): Promise<ExplicitConfirmResult> {
  const response: MessageFormResponse = await buildConfirm(spec).show(player);
  if (response.canceled || response.selection === undefined) {
    return response.cancelationReason === FormCancelationReason.UserBusy ||
      (response.cancelationReason as string | undefined) === "UserBusy"
      ? "busy"
      : "closed";
  }
  if (response.selection === 0) return "confirmed";
  if (response.selection === 1) return "cancelled";
  return "closed";
}

/**
 * Shared ranked join confirmation with fresh quote re-check after form awaits.
 * Used by preset ranked buttons, custom duel modal, and live ranked lobby join.
 */
export async function confirmRankedJoinWithFreshQuote(params: {
  player: Player;
  mode: ColosseumMode;
  stakeTier: StakeTier;
  isCurrent: () => boolean;
  initialFallback?: Partial<Omit<ColosseumJoinQuote, "mode" | "stakeTier">>;
  quoteProvider?: ColosseumQuoteProvider;
  recheckState?: () => { ok: boolean; reason?: string };
}): Promise<{ confirmed: boolean; quote?: ColosseumJoinQuote; reason?: string }> {
  const { player, mode, stakeTier, isCurrent, initialFallback, quoteProvider, recheckState } = params;

  if (!isCurrent()) return { confirmed: false, reason: "stale_session" };

  const preCheck = recheckState?.();
  if (preCheck && !preCheck.ok) {
    if (player.isValid) {
      player.sendMessage(`§e[Colosseum] ${preCheck.reason ?? "Entry is currently unavailable."}`);
    }
    return { confirmed: false, reason: "unavailable" };
  }

  let initialProvided: ColosseumJoinQuote | undefined;
  if (quoteProvider) {
    initialProvided = await quoteProvider(mode, stakeTier);
    if (!isCurrent()) return { confirmed: false, reason: "stale_session" };
    if (!initialProvided || initialProvided.available === false) {
      if (player.isValid) {
        player.sendMessage(
          `§e[Colosseum] ${initialProvided?.unavailableReason ?? "Matchmaking entry is currently unavailable."}`
        );
      }
      return { confirmed: false, reason: "unavailable" };
    }
  }

  const effectiveInitial: ColosseumJoinQuote = {
    mode,
    stakeTier,
    balance: initialProvided ? initialProvided.balance : initialFallback?.balance,
    available: initialProvided ? initialProvided.available : initialFallback?.available,
    unavailableReason: initialProvided?.unavailableReason ?? initialFallback?.unavailableReason,
    viewerElo: initialProvided?.viewerElo ?? initialFallback?.viewerElo,
    opponentElo: initialProvided?.opponentElo ?? initialFallback?.opponentElo,
    opponentLabel: initialProvided?.opponentLabel ?? initialFallback?.opponentLabel,
    lobbyId: initialProvided?.lobbyId ?? initialFallback?.lobbyId,
  };

  if (effectiveInitial.balance !== undefined && effectiveInitial.balance < stakeTier) {
    if (player.isValid) {
      player.sendMessage(
        `§c[Colosseum] Insufficient available balance: Ranked ${mode} requires ${stakeTier} coins (available: ${effectiveInitial.balance} coins).`
      );
    }
    return { confirmed: false, reason: "insufficient_balance" };
  }

  const confirmation = await showConfirmWithClose(player, buildRankedQuoteConfirmSpec(effectiveInitial));
  if (confirmation !== "confirmed" || !isCurrent()) {
    return { confirmed: false, reason: !isCurrent() ? "stale_session" : confirmation };
  }

  const postCheck = recheckState?.();
  if (postCheck && !postCheck.ok) {
    if (player.isValid) {
      player.sendMessage(`§e[Colosseum] ${postCheck.reason ?? "Lobby or arena state changed while confirming. Reopen to review."}`);
    }
    return { confirmed: false, reason: "stale_state" };
  }

  if (quoteProvider) {
    const fresh = await quoteProvider(mode, stakeTier);
    if (!isCurrent()) return { confirmed: false, reason: "stale_session" };
    if (!fresh || fresh.available === false) {
      if (player.isValid) {
        player.sendMessage(
          `§e[Colosseum] ${fresh?.unavailableReason ?? "Matchmaking entry is no longer available. Reopen to review."}`
        );
      }
      return { confirmed: false, reason: "stale_quote" };
    }
    if (fresh.balance !== undefined && fresh.balance < stakeTier) {
      if (player.isValid) {
        player.sendMessage(
          `§c[Colosseum] Insufficient available balance: Ranked ${mode} requires ${stakeTier} coins (available: ${fresh.balance} coins).`
        );
      }
      return { confirmed: false, reason: "insufficient_balance" };
    }
    if (initialProvided && !quotesMatch(initialProvided, fresh)) {
      if (player.isValid) {
        player.sendMessage("§e[Colosseum] Match quote changed while confirming. Reopen to review.");
      }
      return { confirmed: false, reason: "stale_quote" };
    }
    return { confirmed: true, quote: fresh };
  }

  return { confirmed: true, quote: effectiveInitial };
}

export function buildColosseumEconomicsBody(): string {
  const rows1v1 = VALID_STAKE_TIERS.map((stake) => {
    const b = getColosseumWagerBreakdown("1v1", stake);
    return `• ${stake}c stake: ${b.totalPot}c pot · ${b.fee}c fee (${formatCoinsExact(b.perPlayerFee)}c/player) · Winner ${b.winnerPayout}c`;
  }).join("\n");
  const rows2v2 = VALID_STAKE_TIERS.map((stake) => {
    const b = getColosseumWagerBreakdown("2v2", stake);
    return `• ${stake}c stake: ${b.totalPot}c pot · ${b.fee}c fee (${formatCoinsExact(b.perPlayerFee)}c/player) · Team ${b.teamPurse}c (${b.perPlayerShare}c each)`;
  }).join("\n");
  const soloClutchPurses = VALID_STAKE_TIERS.map((stake) => `${getWagerEconomics("2v2", stake).soloClutchPayout}c`).join("/");
  const netPursePercent = 100 - HOUSE_FEE_PERCENT;
  const timeoutClock = formatClock(MAX_MATCH_DURATION_MS);
  const timeoutMinutes = Math.round(MAX_MATCH_DURATION_MS / 60_000);
  const lobbySeconds = Math.round(LOBBY_MS / 1000);

  return [
    tone("value", `Ranked 1v1 (${HOUSE_FEE_PERCENT}% pot fee, no extra debit)`),
    rows1v1,
    "",
    tone("value", `Ranked 2v2 (${HOUSE_FEE_PERCENT}% pot fee, no extra debit)`),
    rows2v2,
    `• Solo clutch (2v2): if your partner disconnects while alive and you win 1v2, you take the full ${netPursePercent}% team purse (${soloClutchPurses}; normal +Elo). A teammate knocked out before disconnecting keeps their share.`,
    "",
    tone("value", "Free Modes (Casual & FFA)"),
    "• Casual 1v1, Casual 2v2, and FFA Practice are free: 0c stake, 0 fee, no coin payouts, and 0 Elo change.",
    "",
    tone("value", "Timeouts, Elo & Arena Rules"),
    `• A ${timeoutMinutes}-minute (${timeoutClock}) timeout is a draw (or mutual final KO): 100% stake refund, 0 fee, 0 Elo.`,
    `• Unfilled ${lobbySeconds}-second lobbies also refund 100% of stakes (0 fee, 0 Elo).`,
    `• Glory Elo (ranked only): starts at ${STARTING_GLORY_ELO}, floor ${GLORY_ELO_FLOOR}, K=${GLORY_ELO_K_FACTOR}.`,
    `• ${COLOSSEUM_RULES_DISCLAIMER}`,
  ].join("\n");
}

export async function showColosseumAuditedResultsMenu(
  player: Player,
  results: readonly ColosseumAuditedResult[] | undefined,
  isCurrent: () => boolean,
  exit: "back" | "close" = "back"
): Promise<"back" | "closed"> {
  if (!isCurrent()) return "closed";
  const list = results ?? [];
  const lines =
    list.length === 0
      ? [
          "No audited Colosseum match results are available yet.",
          "Completed matches appear here only after authoritative settlement.",
        ]
      : list.slice(0, 8).map((r) => {
          const who = r.participants?.length
            ? ` · ${r.participants.map((p) => sanitizePlayerDisplayName(p)).join(" vs ")}`
            : "";
          const stakeTag = r.stake ? ` · ${r.stake}c` : r.stake === null ? " · Free" : "";
          const eloTag =
            typeof r.eloDelta === "number" && r.eloDelta !== 0
              ? ` · Elo ${r.eloDelta > 0 ? `+${r.eloDelta}` : r.eloDelta}`
              : "";
          return `${sanitizePlayerDisplayName(r.label, 36)}${stakeTag}: ${sanitizePlayerDisplayName(r.outcomeText, 40)}${who}${eloTag}`;
        });

  const res = await showMenu(player, {
    area: "Colosseum",
    screen: "Audited results",
    theme: "arena",
    body: lines,
    buttons: [],
    exit,
  });
  if (!isCurrent()) return "closed";
  return res.kind === "selected" && res.id === "exit" && exit === "back" ? "back" : "closed";
}

/**
 * Computes exact wager economics and transparent fee & purse display:
 * 1v1:
 *   5c -> Pot 10c, Fee 1c (0.5c/player), Winner 9c.
 *   10c -> Pot 20c, Fee 2c (1c/player), Winner 18c.
 *   25c -> Pot 50c, Fee 5c (2.5c/player), Winner 45c.
 * 2v2:
 *   5c -> Pot 20c, Fee 2c (0.5c/player), Team Purse 18c (9c each).
 *   10c -> Pot 40c, Fee 4c (1c/player), Team Purse 36c (18c each).
 *   25c -> Pot 100c, Fee 10c (2.5c/player), Team Purse 90c (45c each).
 * Includes the mandatory disclaimer:
 * "Real deaths. Your remaining items stay in your owner-only gravestone. Arena XP is preserved. Respawn at the entrance, collect your items, and restore your previous home spawn. Eliminated fighters cannot rejoin."
 */
export function getColosseumWagerBreakdown(
  mode: ColosseumMode,
  stakeTier: StakeTier
): ColosseumWagerBreakdown {
  const econ: WagerEconomics = getWagerEconomics(mode, stakeTier);
  const perPlayerFee = econ.houseFee / econ.totalPlayers;
  const perPlayerFeeText = formatCoinsExact(perPlayerFee);

  let displayText: string;
  if (mode === "1v1") {
    displayText =
      `1v1 (${stakeTier}c stake):\n` +
      `• Total Pot: ${econ.totalPot} coins (2 fighters × ${stakeTier}c)\n` +
      `• House Fee (${HOUSE_FEE_PERCENT}%): ${econ.houseFee} coin${econ.houseFee === 1 ? "" : "s"} (${perPlayerFeeText}c per player, from pot — no separate debit)\n` +
      `• Winner Takes: ${econ.normalPerWinnerPayout} coins\n\n` +
      `Rules: ${COLOSSEUM_RULES_DISCLAIMER}`;

    return {
      mode,
      stakeTier,
      totalPlayers: 2,
      totalPot: econ.totalPot,
      fee: econ.houseFee,
      perPlayerFee,
      winnerPayout: econ.normalPerWinnerPayout,
      rulesDisclaimer: COLOSSEUM_RULES_DISCLAIMER,
      displayText,
    };
  } else {
    displayText =
      `2v2 (${stakeTier}c stake):\n` +
      `• Total Pot: ${econ.totalPot} coins (4 fighters × ${stakeTier}c)\n` +
      `• House Fee (${HOUSE_FEE_PERCENT}%): ${econ.houseFee} coins (${perPlayerFeeText}c per player, from pot — no separate debit)\n` +
      `• Winning Team Purse: ${econ.netPurse} coins (${econ.normalPerWinnerPayout}c each)\n` +
      `• Solo Clutch Purse: ${econ.soloClutchPayout} coins (if partner disconnects)\n\n` +
      `Rules: ${COLOSSEUM_RULES_DISCLAIMER}`;

    return {
      mode,
      stakeTier,
      totalPlayers: 4,
      totalPot: econ.totalPot,
      fee: econ.houseFee,
      perPlayerFee,
      winnerPayout: econ.normalPerWinnerPayout,
      teamPurse: econ.netPurse,
      perPlayerShare: econ.normalPerWinnerPayout,
      soloClutchPurse: econ.soloClutchPayout,
      rulesDisclaimer: COLOSSEUM_RULES_DISCLAIMER,
      displayText,
    };
  }
}

/**
 * Formats concise one-line wager economics summary.
 */
export function formatColosseumEconomicsSummary(
  mode: ColosseumMode,
  stakeTier: StakeTier
): string {
  const b = getColosseumWagerBreakdown(mode, stakeTier);
  if (mode === "1v1") {
    return `1v1: ${stakeTier}c -> Pot ${b.totalPot}c, Fee ${b.fee}c, Winner ${b.winnerPayout}c`;
  } else {
    return `2v2: ${stakeTier}c -> Pot ${b.totalPot}c, Fee ${b.fee}c, Team Purse ${b.teamPurse}c (${b.perPlayerShare}c each)`;
  }
}

/**
 * Opens Modal Form for Colosseum Duel configuration (Mode + Stake Tier),
 * followed by one explicit ranked quote confirmation before committing.
 */
export async function openColosseumDuelModal(
  player: Player,
  onSubmit?: (mode: ColosseumMode, stakeTier: StakeTier) => void | Promise<void>,
  options?: Omit<ColosseumMainMenuOptions, "onQueue">
): Promise<{
  canceled: boolean;
  mode?: ColosseumMode;
  stakeTier?: StakeTier;
  breakdown?: ColosseumWagerBreakdown;
}> {
  if (!player || !player.isValid) return { canceled: true };

  if (!SessionManager.acquire(player, "colosseum_duel_modal")) {
    player.sendMessage("§e[Colosseum] You already have an open menu.");
    return { canceled: true };
  }

  const sessionToken = SessionManager.token(player);
  const current = () =>
    player.isValid &&
    SessionManager.isCurrent(player, sessionToken) &&
    (options?.valid ? options.valid() : true);
  try {
    const modeOptions = ["1v1 Duel (2 fighters)", "2v2 Team Battle (4 fighters)"];
    const stakeOptions = [
      "5 Coins (1v1: Pot 10c/Win 9c | 2v2: Pot 20c/Purse 18c)",
      "10 Coins (1v1: Pot 20c/Win 18c | 2v2: Pot 40c/Purse 36c)",
      "25 Coins (1v1: Pot 50c/Win 45c | 2v2: Pot 100c/Purse 90c)",
    ];

    let defaultModeIdx = 0;
    let defaultStakeIdx = 0;
    let defaultRulesAck = false;

    for (let step = 0; step < 30 && current(); step++) {
      const form = new ModalFormData()
        .title("Colosseum Duel Setup")
        .dropdown("Select Duel Mode", modeOptions, { defaultValueIndex: defaultModeIdx })
        .dropdown("Select Stake Tier", stakeOptions, { defaultValueIndex: defaultStakeIdx })
        .toggle("I understand that gear wears and remaining items go to my gravestone", { defaultValue: defaultRulesAck });

      const res: ModalFormResponse = await form.show(player);
      if (res.canceled || !res.formValues || !current()) {
        return { canceled: true };
      }

      if (res.formValues[2] !== true) {
        player.sendMessage("§eReview the arena death and gear rules before joining.");
        return { canceled: true };
      }

      const modeIdx = Number(res.formValues[0]) || 0;
      const stakeIdx = Number(res.formValues[1]) || 0;

      const mode: ColosseumMode = modeIdx === 1 ? "2v2" : "1v1";
      const stakeTier: StakeTier = stakeIdx === 2 ? 25 : stakeIdx === 1 ? 10 : 5;

      const breakdown = getColosseumWagerBreakdown(mode, stakeTier);

      if (!onSubmit) {
        player.sendMessage("§c[Colosseum] Service unavailable: matchmaking queue is currently offline.");
        return {
          canceled: false,
          mode,
          stakeTier,
          breakdown,
        };
      }

      const viewer = resolveColosseumViewer(options?.viewer);
      const balance = options?.balance ?? viewer?.balance;
      const confirmed = await confirmRankedJoinWithFreshQuote({
        player,
        mode,
        stakeTier,
        isCurrent: current,
        initialFallback: { balance, viewerElo: viewer?.elo },
        quoteProvider: options?.quote,
      });
      if (!confirmed.confirmed) {
        if (confirmed.reason === "cancelled" && current()) {
          defaultModeIdx = modeIdx === 1 ? 1 : 0;
          defaultStakeIdx = stakeIdx === 2 ? 2 : stakeIdx === 1 ? 1 : 0;
          defaultRulesAck = true;
          continue;
        }
        return { canceled: true };
      }
      if (!current()) {
        return { canceled: true };
      }

      SessionManager.release(player);
      try {
        await onSubmit(mode, stakeTier);
      } catch (err) {
        if (player.isValid) {
          player.sendMessage(`§c[Colosseum] Queue error: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      return {
        canceled: false,
        mode,
        stakeTier,
        breakdown,
      };
    }
    return { canceled: true };
  } finally {
    if (SessionManager.isCurrent(player, sessionToken)) SessionManager.release(player);
  }
}

/**
 * Opens the main Colosseum ranked hub action menu.
 */
export async function openColosseumMainMenu(
  player: Player,
  options?: ColosseumMainMenuOptions
): Promise<void> {
  if (!player || !player.isValid) return;
  if (options?.valid && !options.valid()) return;

  if (!SessionManager.acquire(player, "colosseum_main_menu")) {
    player.sendMessage("§e[Colosseum] You already have an open menu.");
    return;
  }

  const sessionToken = SessionManager.token(player);
  const current = () =>
    player.isValid &&
    SessionManager.isCurrent(player, sessionToken) &&
    (options?.valid ? options.valid() : true);
  let goBack = false;
  try {
    for (let step = 0; step < 30 && current(); step++) {
      const viewer = resolveColosseumViewer(options?.viewer);
      const effectiveBalance = options?.balance ?? viewer?.balance;
      const balText =
        effectiveBalance !== undefined
          ? `§7Your Balance: §6${effectiveBalance.toLocaleString()} coins`
          : `§7Your Balance: §eUnavailable`;
      const eloLine = formatViewerGloryLine(viewer);
      const timeoutClock = formatClock(MAX_MATCH_DURATION_MS);

      const perPlayerFeeList = VALID_STAKE_TIERS.map((s) => `${formatPerPlayerFeeCoins("1v1", s)}c`).join(" / ");
      const lobbySeconds = Math.round(LOBBY_MS / 1000);

      const body =
        `§6⚔ The Imperial Colosseum ⚔\n` +
        `§7Ranked gladiatorial arena. Rated 1v1 and 2v2 matches grant Glory Elo.\n` +
        balText +
        (eloLine ? `\n${eloLine}` : "") +
        `\n\n§eRules & Safeguards:\n` +
        `§f${HOUSE_FEE_PERCENT}% pot fee (${perPlayerFeeList} per player) is taken from the pot with no separate debit. ${timeoutClock} timeout is a draw with 100% refund.\n` +
        `§fUse your own gear; normal wear applies. Normal potion effects may carry in, and potions and golden apples are allowed during play. Wilderness streak powers stay disabled.\n` +
        `§fSpectators may throw any potion, including harmful ones. Their direct attacks and arrows remain blocked.\n` +
        `§f${COLOSSEUM_RULES_DISCLAIMER}\n\n` +
        `§7Choose a wager tier or configure custom duel:`;

      const hasResults = Boolean(options?.openResults || options?.auditedResults !== undefined);
      const econ1v1Default = getWagerEconomics("1v1", 10);
      const econ2v2Default = getWagerEconomics("2v2", 10);
      const buttons: MenuButton<"solo" | "pairs" | "custom" | "rules" | "leaderboard" | "results">[] = [
        { id: "solo", label: "1v1 Duel (10c Stake)", detail: `Pot ${econ1v1Default.totalPot}c | Fee ${formatPerPlayerFeeCoins("1v1", 10)}c/ea | Winner ${econ1v1Default.normalPerWinnerPayout}c`, icon: "textures/items/iron_sword" },
        { id: "pairs", label: "2v2 Team Battle (10c Stake)", detail: `Pot ${econ2v2Default.totalPot}c | Fee ${formatPerPlayerFeeCoins("2v2", 10)}c/ea | Team ${econ2v2Default.netPurse}c (${econ2v2Default.normalPerWinnerPayout}c ea)`, icon: "textures/items/gold_sword" },
        { id: "custom", label: "Configure Custom Duel", detail: `Choose ${VALID_MODES.join("/")} and ${VALID_STAKE_TIERS.map((s) => `${s}c`).join("/")}` },
        { id: "rules", label: "View All Stake Tiers & Purses", icon: "textures/items/book_normal" },
        ...(options?.leaderboard
          ? [{ id: "leaderboard" as const, label: "Glory standings", detail: "Arena Elo leaderboard", icon: "textures/items/gold_ingot" }]
          : []),
        ...(hasResults
          ? [{ id: "results" as const, label: "Recent results", detail: "Audited match outcomes", icon: "textures/items/paper" }]
          : []),
      ];

      const exitMode = options?.exit ?? "close";
      const res = await showMenu(player, {
        area: "Imperial Colosseum",
        theme: "arena",
        body: [body],
        exit: exitMode,
        summary: {
          caption: "Your balance",
          headline: effectiveBalance !== undefined ? `${effectiveBalance} coins` : "Unavailable",
          note: `Rated matches grant Glory Elo. Bring your own gear; normal wear applies. The first entrant hosts a ${lobbySeconds}-second lobby.`,
        },
        buttons,
      });
      if (res.kind !== "selected" || !current()) return;
      if (res.id === "exit") {
        if (exitMode === "back") goBack = true;
        return;
      }

      if (res.id === "solo" || res.id === "pairs") {
        const mode: ColosseumMode = res.id === "solo" ? "1v1" : "2v2";
        if (!options?.onQueue) {
          player.sendMessage("§c[Colosseum] Service unavailable: matchmaking queue is currently offline.");
          return;
        }
        const confirmed = await confirmRankedJoinWithFreshQuote({
          player,
          mode,
          stakeTier: 10,
          isCurrent: current,
          initialFallback: { balance: effectiveBalance, viewerElo: viewer?.elo },
          quoteProvider: options.quote,
        });
        if (!confirmed.confirmed) {
          if (confirmed.reason === "cancelled" && current()) continue;
          return;
        }
        if (!current()) return;
        SessionManager.release(player);
        try {
          await options.onQueue(mode, 10);
        } catch (err) {
          if (player.isValid) {
            player.sendMessage(`§c[Colosseum] Queue error: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
        return;
      }

      if (res.id === "custom") {
        SessionManager.release(player);
        await openColosseumDuelModal(player, options?.onQueue, options);
        return;
      }

      if (res.id === "rules") {
        SessionManager.release(player);
        await openColosseumEconomicsView(player, options);
        return;
      }

      if (res.id === "leaderboard" && options?.leaderboard) {
        SessionManager.release(player);
        await options.leaderboard();
        return;
      }

      if (res.id === "results") {
        if (options?.openResults) {
          SessionManager.release(player);
          await options.openResults();
          return;
        }
        if (options?.auditedResults !== undefined) {
          const list =
            typeof options.auditedResults === "function"
              ? options.auditedResults()
              : options.auditedResults;
          const nav = await showColosseumAuditedResultsMenu(player, list, current, "back");
          if (nav === "back" && current()) continue;
        }
        return;
      }
      return;
    }
  } finally {
    if (SessionManager.isCurrent(player, sessionToken)) SessionManager.release(player);
    if (goBack && player.isValid && (options?.valid ? options.valid() : true) && options?.onBack) {
      await options.onBack();
    }
  }
}

/**
 * Displays full breakdown of all Colosseum stake tiers.
 */
export async function openColosseumEconomicsView(
  player: Player,
  options?: ColosseumMainMenuOptions
): Promise<void> {
  if (!player || !player.isValid) return;

  if (!SessionManager.acquire(player, "colosseum_econ_view")) {
    player.sendMessage("§e[Colosseum] You already have an open menu.");
    return;
  }

  const sessionToken = SessionManager.token(player);
  const current = () =>
    player.isValid &&
    SessionManager.isCurrent(player, sessionToken) &&
    (options?.valid ? options.valid() : true);
  try {
    const res = await showMenu(player, {
      area: "Colosseum",
      screen: "Stakes & purses",
      theme: "arena",
      body: [buildColosseumEconomicsBody()],
      buttons: [],
      exit: "back",
    });
    if (res.kind === "selected" && res.id === "exit" && current()) {
      SessionManager.release(player);
      await openColosseumMainMenu(player, options);
    }
  } finally {
    if (SessionManager.isCurrent(player, sessionToken)) SessionManager.release(player);
  }
}

// ============================================================================
// Bounty Board Calculations & UI
// ============================================================================

/**
 * Formats transparent 10% fee breakdown for bounty postings:
 * e.g. "Post 20c: Costs 22c total [20c reward + 2c fee]".
 */
export function formatBountyFeeBreakdown(amount: number): string {
  if (!isValidBountyAmount(amount)) {
    return `Invalid bounty amount: ${amount}`;
  }
  const fee = calculatePostingFee(amount);
  const total = amount + fee;
  return `Post ${amount}c: Costs ${total}c total [${amount}c reward + ${fee}c fee]`;
}

/**
 * Calculates principal, 10% fee, and total cost breakdown for player postings.
 */
export function calculateBountyFeeBreakdown(amount: number): BountyFeeBreakdown {
  if (!isValidBountyAmount(amount)) {
    throw new Error(`Bounty amount must be 10, 20, 30, 40, or 50 coins (received: ${amount})`);
  }
  const fee = calculatePostingFee(amount);
  const totalCost = amount + fee;
  return {
    principal: amount,
    fee,
    totalCost,
    displayText: formatBountyFeeBreakdown(amount),
  };
}

/**
 * Validates player bounty posting rules:
 * - Cannot bounty self
 * - Amount must be valid (10, 20, 30, 40, 50)
 * - Rejects if player pool would exceed 50c
 */
export function validateBountyPost(
  targetAccountId: string,
  posterAccountId: string,
  amount: number,
  currentContract?: BountyContract
): BountyPostValidation {
  if (!targetAccountId || !posterAccountId) {
    return { valid: false, error: "Target and poster account IDs are required." };
  }

  if (targetAccountId.trim().toLowerCase() === posterAccountId.trim().toLowerCase()) {
    return { valid: false, error: "You cannot post a bounty on yourself." };
  }

  if (!isValidBountyAmount(amount)) {
    return {
      valid: false,
      error: `Bounty amount must be 10, 20, 30, 40, or 50 coins (received: ${amount}).`,
    };
  }

  if (currentContract) {
    const currentPool = currentContract.playerPool ?? 0;
    const remainingAllowed = Math.max(0, MAX_PLAYER_POOL - currentPool);

    if (currentPool + amount > MAX_PLAYER_POOL) {
      return {
        valid: false,
        error: `Player pool would exceed maximum ${MAX_PLAYER_POOL} coins. Current pool is ${currentPool}c; adding ${amount}c would total ${currentPool + amount}c (maximum additional contribution allowed: ${remainingAllowed}c).`,
        remainingAllowed,
      };
    }
  }

  return { valid: true, remainingAllowed: MAX_PLAYER_POOL - (currentContract?.playerPool ?? 0) };
}

/**
 * Checks 4-hour cancellation eligibility for a posted bounty contribution:
 * - Poster can cancel if 4 hours have elapsed since posting.
 * - Refunds principal (100%), retains fee (non-refundable).
 * - Blocks cancellation and reports remaining duration if < 4 hours.
 */
export function checkBountyCancellationEligibility(
  contribution: BountyContribution,
  nowUtcMs = Date.now()
): CancellationEligibility {
  const elapsed = nowUtcMs - contribution.postedAtUtcMs;
  const isEligible = elapsed >= CANCELLATION_LOCK_DURATION_MS;

  if (!isEligible) {
    const remainingMs = CANCELLATION_LOCK_DURATION_MS - elapsed;
    const remainingMin = Math.ceil(remainingMs / 60_000);
    const hours = Math.floor(remainingMin / 60);
    const mins = remainingMin % 60;
    const timeText = hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;

    return {
      eligible: false,
      remainingMs,
      displayText: `Cancellation locked: 4 hours have not elapsed. Remaining: ${timeText}. Principal is locked until unlock.`,
    };
  }

  return {
    eligible: true,
    remainingMs: 0,
    displayText: `Eligible for cancellation. Refunds ${contribution.amount}c principal (retains ${contribution.fee}c non-refundable fee).`,
  };
}

/**
 * Formats date-aware tracking compass purchase details:
 * - Cost: 2 coins.
 * - Sunday-Friday: routed to Daily Lottery pot.
 * - Saturday: routed to Royal Treasury (Mega funding day).
 */
export function getTrackingCompassPurchaseDetails(
  nowEpochMs = Date.now()
): TrackingCompassDetails {
  const isSaturday = isSaturdayInChicago(nowEpochMs);
  const feeDestination = isSaturday ? "Royal Treasury" : "Daily Lottery";
  const displayText = isSaturday
    ? `Tracking Compass costs 2 coins (Date-aware fee routed to Royal Treasury [Saturday Mega funding day]).`
    : `Tracking Compass costs 2 coins (Date-aware fee routed to Daily Lottery pot).`;

  return {
    cost: TRACKING_COMPASS_COST,
    feeDestination,
    isSaturday,
    displayText,
  };
}

/**
 * Opens the main Bounty Board UI showing active bounties and actions.
 */
export async function openBountyBoardMenu(
  player: Player,
  context: BountyBoardContext
): Promise<void> {
  if (!player || !player.isValid) return;

  if (!SessionManager.acquire(player, "bounty_board_menu")) {
    player.sendMessage("§e[Bounty Board] You already have an open menu.");
    return;
  }

  const sessionToken=SessionManager.token(player);
  const current=()=>player.isValid&&SessionManager.isCurrent(player,sessionToken);
  try {
    const active = context.activeContracts.filter((c) => c.status === "ACTIVE");

    let body =
      `§6⚔ Royal Bounty Board ⚔\n` +
      `§7Civic bounties (50c) issued on 5-kill rampages. Player pool caps at 50c (100c max jackpot).\n` +
      `§7Settlement: Hunter receives 100% of pot in wilderness. Outlaw surviving until 21:30 Chicago takes up to 75c.\n\n` +
      `§fActive Wanted Bounties (${active.length}):`;

    const res=await showMenu(player,{area:'Royal Bounty Board',body:[body],exit:'close',buttons:[
      ...active.map(c=>({id:'contract:'+c.contractId,label:sanitizePlayerDisplayName(c.targetAccountId)+' · Streak: '+c.targetStreak,
        detail:'Jackpot: '+c.totalPool+'c · Civic: '+c.civicPool+'c · Pool: '+c.playerPool+'c · Expires '+new Date(c.expiryUtcMs).toISOString(),icon:'textures/items/iron_sword'})),
      {id:'post',label:'Post Bounty',detail:'Add 10c–50c to a target’s pool',icon:'textures/items/gold_ingot'},
      {id:'cancel',label:'My Posted Bounties',detail:'4-hour cancellation and refunds'},
      {id:'compass',label:'Purchase Tracking Compass',detail:'2 coins',icon:'textures/items/compass_item'}]});
    if(res.kind!=='selected'||!current())return;
    if(res.id==='post'){
      SessionManager.release(player);
      await openPostBountyModal(player, context);
      return;
    }

    if (res.id==='cancel') {
      SessionManager.release(player);
      await openPosterCancellationMenu(player, context);
      return;
    }

    if (res.id==='compass') {
      SessionManager.release(player);
      await openPurchaseCompassMenu(player, context);
      return;
    }

    // Selected an active bounty
    const selectedContract=active.find(c=>'contract:'+c.contractId===res.id);
    if (!selectedContract) return;

    SessionManager.release(player);
    await openBountyDetailsView(player, selectedContract, context);
  } finally {
    if(SessionManager.isCurrent(player,sessionToken))SessionManager.release(player);
  }
}

/**
 * Opens detailed view of a specific bounty contract.
 */
export async function openBountyDetailsView(
  player: Player,
  contract: BountyContract,
  context: BountyBoardContext
): Promise<void> {
  if (!player || !player.isValid) return;

  if (!SessionManager.acquire(player, "bounty_details_view")) {
    player.sendMessage("§e[Bounty Board] You already have an open menu.");
    return;
  }

  const sessionToken=SessionManager.token(player);
  const current=()=>player.isValid&&SessionManager.isCurrent(player,sessionToken);
  try {
    const targetName = sanitizePlayerDisplayName(contract.targetAccountId);
    const expDate = new Date(contract.expiryUtcMs).toISOString().replace("T", " ").slice(0, 16);

    const body =
      `§6Wanted Target: §f${targetName}\n\n` +
      `§7Current Streak: §e${contract.targetStreak} Kills\n` +
      `§7Civic Bounty: §a${contract.civicPool} coins §7(Royal Treasury)\n` +
      `§7Player Pool: §e${contract.playerPool} / ${MAX_PLAYER_POOL} coins\n` +
      `§7Total Jackpot: §6${contract.totalPool} / ${MAX_TOTAL_BOUNTY} coins\n` +
      `§7Expiry Deadline: §b${expDate} Chicago\n\n` +
      `§eSettlement Terms:\n` +
      `• Hunter claim: 100% of jackpot (${contract.totalPool} coins) + severed head.\n` +
      `• Target survival (21:30): Outlaw receives 50c civic + 50% player pool (up to 75c total).\n` +
      `• Remaining 50% player pool refunded to contributors.\n` +
      `• 4-Hour cancellation: Posters can cancel 4 hours after posting for full principal refund (retains 10% fee).`;

    const res=await showMenu(player,{area:'Target: '+targetName,body:[body],exit:'close',buttons:[
      {id:'contribute',label:'Contribute to pool',icon:'textures/items/gold_ingot'},{id:'back',label:'Back to Bounty Board',icon:'textures/ui/arrow_left'}]});
    if(res.kind!=='selected'||!current())return;
    if(res.id==='contribute'){
      SessionManager.release(player);
      await openPostBountyModal(player, context, contract.targetAccountId);
    } else if (res.id==='back') {
      SessionManager.release(player);
      await openBountyBoardMenu(player, context);
    }
  } finally {
    if(SessionManager.isCurrent(player,sessionToken))SessionManager.release(player);
  }
}

/**
 * Opens Modal Form to post a bounty contribution with transparent 10% fee breakdown.
 */
export async function openPostBountyModal(
  player: Player,
  context: BountyBoardContext,
  defaultTarget?: string
): Promise<void> {
  if (!player || !player.isValid) return;

  if (!SessionManager.acquire(player, "post_bounty_modal")) {
    player.sendMessage("§e[Bounty Board] You already have an open menu.");
    return;
  }

  const sessionToken=SessionManager.token(player);
  const current=()=>player.isValid&&SessionManager.isCurrent(player,sessionToken);
  try {
    const targets = context.onlineWantedPlayers ?? [];
    const targetOptions = targets.length > 0 ? [...targets] : ["Enter target in text field below"];
    let defaultIdx = 0;
    if (defaultTarget) {
      const idx = targets.indexOf(defaultTarget);
      if (idx >= 0) defaultIdx = idx;
    }

    const amountOptions = [
      "10 Coins -> Costs 11c total [10c reward + 1c fee]",
      "20 Coins -> Costs 22c total [20c reward + 2c fee]",
      "30 Coins -> Costs 33c total [30c reward + 3c fee]",
      "40 Coins -> Costs 44c total [40c reward + 4c fee]",
      "50 Coins -> Costs 55c total [50c reward + 5c fee]",
    ];

    const form = new ModalFormData()
      .title("Post Wanted Bounty")
      .textField("Target Player Name (leave blank to use dropdown)", "Player name", { defaultValue: defaultTarget ?? "" })
      .dropdown("Select Target (from active/wanted list)", targetOptions, { defaultValueIndex: defaultIdx })
      .dropdown("Select Bounty Amount (10% fee applied)", amountOptions, { defaultValueIndex: 1 });

    const res: ModalFormResponse = await form.show(player);
    if (res.canceled || !res.formValues || !current()) return;

    const manualName = String(res.formValues[0] ?? "").trim();
    const dropdownIdx = Number(res.formValues[1]) || 0;
    const amountIdx = Number(res.formValues[2]) || 0;

    const target = manualName.length > 0 ? manualName : targets[dropdownIdx] ?? "";
    const amount: ValidBountyAmount = VALID_PLAYER_CONTRIBUTION_AMOUNTS[amountIdx] ?? 20;

    const existingContract = context.activeContracts.find(
      (c) => c.status === "ACTIVE" && c.targetAccountId.toLowerCase() === target.toLowerCase()
    );

    const validation = validateBountyPost(target, player.name, amount, existingContract);
    if (!validation.valid) {
      player.sendMessage(`§c[Bounty Board] Rejected: ${validation.error}`);
      return;
    }

    const feeBreakdown = calculateBountyFeeBreakdown(amount);
    if (context.playerBalance !== undefined && context.playerBalance < feeBreakdown.totalCost) {
      player.sendMessage(
        `§c[Bounty Board] Insufficient funds: Posting ${amount}c requires ${feeBreakdown.totalCost}c (${amount}c reward + ${feeBreakdown.fee}c fee). You have ${context.playerBalance}c.`
      );
      return;
    }

    if (context.onPostBounty) {
      try {
        const postRes = await context.onPostBounty(target, amount);
        if (postRes.success) {
          player.sendMessage(`§a[Bounty Board] Successfully posted ${amount}c bounty on ${target}! Debited ${feeBreakdown.totalCost}c.`);
        } else {
          player.sendMessage(`§c[Bounty Board] Post failed: ${postRes.error ?? "Unknown error"}`);
        }
      } catch (err) {
        player.sendMessage(`§c[Bounty Board] Post error: ${err instanceof Error ? err.message : String(err)}`);
      }
    } else {
      player.sendMessage("§c[Bounty Board] Service unavailable: bounty posting is currently offline.");
    }
  } finally {
    if(SessionManager.isCurrent(player,sessionToken))SessionManager.release(player);
  }
}

/**
 * Opens 4-Hour Cancellation menu for poster's active contributions.
 */
export async function openPosterCancellationMenu(
  player: Player,
  context: BountyBoardContext
): Promise<void> {
  if (!player || !player.isValid) return;

  if (!SessionManager.acquire(player, "poster_cancel_menu")) {
    player.sendMessage("§e[Bounty Board] You already have an open menu.");
    return;
  }

  const sessionToken=SessionManager.token(player);
  const current=()=>player.isValid&&SessionManager.isCurrent(player,sessionToken);
  try {
    const myContributions = (context.playerContributions ?? []).filter((c) => c.status === "ACTIVE");
    const now = Date.now();

    const body =
      `§6⚔ My Posted Bounty Contributions ⚔\n` +
      `§74-Hour Cancellation Rule:\n` +
      `• Contributions can be cancelled 4 hours after posting.\n` +
      `• Refunds 100% principal (retains 10% non-refundable posting fee).\n` +
      `• Active contributions (${myContributions.length}):`;

    const res=await showMenu(player,{area:'Bounty Cancellation',exit:'close',body:[body],buttons:[
      ...myContributions.map(c=>{
        const eligible=checkBountyCancellationEligibility(c,now),target=sanitizePlayerDisplayName(c.targetAccountId);
        return {id:'contribution:'+c.contributionId,label:(eligible.eligible?'Cancel ready · ':'Locked · ')+target,
          detail:eligible.eligible?'Refund '+c.amount+'c · Fee '+c.fee+'c retained':c.amount+'c principal · Unlocks in '+Math.ceil(eligible.remainingMs/60000)+'m',
          icon:eligible.eligible?'textures/ui/check':'textures/ui/lock'};
      }),{id:'back',label:'Back to Bounty Board',icon:'textures/ui/arrow_left'}]});
    if(res.kind!=='selected'||!current())return;
    if(res.id==='back'){
      SessionManager.release(player);
      await openBountyBoardMenu(player, context);
      return;
    }

    // Selected a contribution
    const selected=myContributions.find(row=>'contribution:'+row.contributionId===res.id);
    if (!selected) return;

    const eligibility = checkBountyCancellationEligibility(selected, now);
    if (!eligibility.eligible) {
      player.sendMessage(`§e[Bounty Board] ${eligibility.displayText}`);
      return;
    }

    // Eligible: proceed with cancellation
    if (context.onCancelContribution) {
      try {
        const cancelRes = await context.onCancelContribution(selected.contributionId);
        if (cancelRes.success) {
          player.sendMessage(
            `§a[Bounty Board] Contribution cancelled. Refunded ${cancelRes.refundAmount ?? selected.amount} coins principal (retained ${selected.fee}c fee).`
          );
        } else {
          player.sendMessage(`§c[Bounty Board] Cancellation failed: ${cancelRes.error ?? "Unknown error"}`);
        }
      } catch (err) {
        player.sendMessage(`§c[Bounty Board] Cancellation error: ${err instanceof Error ? err.message : String(err)}`);
      }
    } else {
      player.sendMessage("§c[Bounty Board] Service unavailable: bounty cancellation is currently offline.");
    }
  } finally {
    if(SessionManager.isCurrent(player,sessionToken))SessionManager.release(player);
  }
}

/**
 * Opens purchase menu for date-aware Tracking Compass (2 coins).
 */
export async function openPurchaseCompassMenu(
  player: Player,
  context: BountyBoardContext
): Promise<void> {
  if (!player || !player.isValid) return;

  if (!SessionManager.acquire(player, "purchase_compass_menu")) {
    player.sendMessage("§e[Bounty Board] You already have an open menu.");
    return;
  }

  const sessionToken=SessionManager.token(player);
  const current=()=>player.isValid&&SessionManager.isCurrent(player,sessionToken);
  try {
    const details = getTrackingCompassPurchaseDetails(Date.now());
    const balText =
      context.playerBalance !== undefined
        ? `§6${context.playerBalance.toLocaleString()} coins`
        : `§eUnavailable`;

    const body =
      `§6🧭 Wilderness Tracking Compass\n\n` +
      `§7Price: §62 coins §7(date-aware fee)\n` +
      `§7Fee Routing: §e${details.feeDestination}\n` +
      `§7Your Balance: ${balText}\n\n` +
      `§eTracking Abilities:\n` +
      `• Attunes to nearest active wanted outlaw in the wilderness.\n` +
      `• Target updates every 30 seconds (accelerates to 5 seconds if target has 7-9 streak!).\n` +
      `• Zero world entity block changes (pure HUD/compass navigation).\n\n` +
      `§fWould you like to purchase a Tracking Compass?`;

    const res = await showConfirm(player, {
      area: "Buy Tracking Compass", screen: '',
      lines: [body],
      confirmLabel: "Purchase (2 Coins)"
    });
    if (res !== 'confirmed' || !current()) return;

    if (context.playerBalance !== undefined && context.playerBalance < TRACKING_COMPASS_COST) {
      player.sendMessage(`§c[Bounty Board] Insufficient funds: Tracking Compass costs 2 coins (you have ${context.playerBalance}c).`);
      return;
    }

    if (context.onPurchaseCompass) {
      try {
        const pRes = await context.onPurchaseCompass();
        if (pRes.success) {
          player.sendMessage(`§a[Bounty Board] Tracking Compass purchased for 2 coins! Fee routed to ${details.feeDestination}.`);
        } else {
          player.sendMessage(`§c[Bounty Board] Purchase failed: ${pRes.error ?? "Unknown error"}`);
        }
      } catch (err) {
        player.sendMessage(`§c[Bounty Board] Purchase error: ${err instanceof Error ? err.message : String(err)}`);
      }
    } else {
      player.sendMessage("§c[Bounty Board] Service unavailable: compass purchasing is currently offline.");
    }
  } finally {
    if(SessionManager.isCurrent(player,sessionToken))SessionManager.release(player);
  }
}

// ============================================================================
// Mega Lottery Calculations & UI
// ============================================================================

/**
 * Computes Mega Lottery status view model:
 * - Saturday 22:00 pot (200c)
 * - Distinct buyer count
 * - Quorum status (min 3 buyers)
 * - Account ticket limits (max 3/round)
 */
export function getMegaLotteryStatusView(
  roundState?: MegaRoundState,
  userTicketCount = 0
): MegaLotteryViewDetails {
  const pot = MEGA_PRIZE_COINS;
  const ticketPrice = MEGA_TICKET_PRICE_COINS;
  const distinctBuyerCount = roundState?.distinctBuyerCount ?? 0;
  const quorumMin = MEGA_QUORUM_ACCOUNTS;
  const quorumMet = distinctBuyerCount >= quorumMin;

  const quorumStatusText = quorumMet
    ? `Quorum Met (${distinctBuyerCount}/${quorumMin} buyers) - Draw active!`
    : `Pending Quorum (${distinctBuyerCount}/${quorumMin} buyers required)`;

  const maxTickets = MEGA_MAX_TICKETS_PER_ACCOUNT;
  const safeUserTickets = Number.isFinite(userTicketCount) ? Math.floor(userTicketCount) : 0;
  const userTickets = Math.min(maxTickets, Math.max(0, safeUserTickets));
  const remainingAllowed = Math.max(0, maxTickets - userTickets);

  return {
    pot,
    ticketPrice,
    distinctBuyerCount,
    quorumMin,
    quorumMet,
    quorumStatusText,
    userTickets,
    maxTickets,
    remainingAllowed,
    drawScheduleText: `${MEGA_DRAW_DAY} ${MEGA_DRAW_CLOCK} ${LOTTERY_TIMEZONE}`,
  };
}

type MegaMenuChoice = `tickets:${number}` | "entries" | "rules";

function isMegaRoundOpen(roundState?: MegaRoundState): boolean {
  return !roundState || roundState.status === "OPEN";
}

function megaPurchasableCount(
  context: MegaLotteryUIContext,
  view: MegaLotteryViewDetails
): number {
  if (!isMegaRoundOpen(context.roundState)) return 0;
  if (context.playerBalance === undefined) return view.remainingAllowed;
  if (!Number.isFinite(context.playerBalance) || context.playerBalance < view.ticketPrice) return 0;
  const affordable = Math.floor(context.playerBalance / view.ticketPrice);
  return Math.max(0, Math.min(view.remainingAllowed, affordable));
}

function buildMegaMainBody(
  context: MegaLotteryUIContext,
  view: MegaLotteryViewDetails,
  isOpen: boolean,
  purchasableCount: number
): string {
  const balText =
    context.playerBalance !== undefined
      ? `§6${context.playerBalance.toLocaleString()} coins`
      : `§eUnavailable`;

  const quorumLine = view.quorumMet
    ? `Quorum met (${view.distinctBuyerCount}/${view.quorumMin} buyers) · 100% refund if under ${view.quorumMin}.`
    : `Buyers: ${view.distinctBuyerCount}/${view.quorumMin} needed · 100% refund if under ${view.quorumMin}.`;

  let statusNote = "";
  if (!isOpen) {
    statusNote =
      context.roundState?.status === "DRAWN"
        ? "Sales closed: draw finished. Check your bank for winnings."
        : context.roundState?.status === "CANCELLED"
          ? `Round cancelled: fewer than ${view.quorumMin} buyers; 100% refunded.`
          : "Ticket sales are not open right now.";
  } else if (view.remainingAllowed === 0) {
    statusNote = `Limit reached: you have all ${view.maxTickets}/${view.maxTickets} tickets this round.`;
  } else if (context.playerBalance !== undefined && context.playerBalance < view.ticketPrice) {
    statusNote = `Insufficient funds: tickets cost ${view.ticketPrice} coins each.`;
  } else if (purchasableCount < view.remainingAllowed && context.playerBalance !== undefined) {
    statusNote = `${view.ticketPrice} coins each · showing affordable options.`;
  }

  return [
    `§6${view.pot} coins§r · ${MEGA_DRAW_DAY} ${MEGA_DRAW_CLOCK} Chicago`,
    `Your entries: ${view.userTickets}/${view.maxTickets} · Your Balance: ${balText}§r`,
    quorumLine,
    ...(statusNote ? [statusNote] : []),
  ].join("\n");
}

export function buildMegaRulesLines(): string[] {
  const refSchedule = computeMegaRoundSchedule(MEGA_SCHEDULE_REF_EPOCH_MS);
  const openCivil = utcEpochToChicagoCivil(refSchedule.weekStartEpochMs);
  const closeCivil = utcEpochToChicagoCivil(refSchedule.salesCloseEpochMs - 1000);
  const drawCivil = utcEpochToChicagoCivil(refSchedule.drawTargetEpochMs);
  const openDay = WEEKDAYS[dayOfWeek(openCivil.year, openCivil.month, openCivil.day)];
  const drawDay = WEEKDAYS[dayOfWeek(drawCivil.year, drawCivil.month, drawCivil.day)];
  const openClock = hhmm(openCivil.hour, openCivil.minute);
  const closeClock = `${hhmm(closeCivil.hour, closeCivil.minute)}:${String(closeCivil.second).padStart(2, "0")}`;
  const fundingClock = hhmm(MEGA_FUNDING_DEADLINE_HOUR, MEGA_FUNDING_DEADLINE_MINUTE);
  const drawClock = hhmm(drawCivil.hour, drawCivil.minute);

  return [
    tone("value", `Schedule (${LOTTERY_TIMEZONE})`),
    `• Sales open ${openDay} ${openClock} (once ${MEGA_PRIZE_COINS}c prize is reserved) and close ${drawDay} ${closeClock}.`,
    `• Funding cutoff: requires ${MEGA_PRIZE_COINS}c Royal Treasury reserve before ${drawDay} ${fundingClock} Chicago (skips the week if missed).`,
    `• Draw runs ${drawDay} ${drawClock} Chicago.`,
    "",
    tone("value", "Tickets & Prize"),
    `• ${MEGA_TICKET_PRICE_COINS} coins per ticket · max ${MEGA_MAX_TICKETS_PER_ACCOUNT} tickets per round.`,
    `• Fixed ${MEGA_PRIZE_COINS}-coin pot reserved from the Royal Treasury.`,
    "",
    tone("value", "Quorum, Refunds & History"),
    `• Needs at least ${MEGA_QUORUM_ACCOUNTS} distinct buyers.`,
    `• Quorum met: 1 ticket drawn uniformly for ${MEGA_PRIZE_COINS} coins.`,
    `• Under ${MEGA_QUORUM_ACCOUNTS} buyers: cancelled with 100% refund (no rollover).`,
    "• Prizes and refunds credit automatically to your bank account, even while offline.",
    "• Daily Lottery → Last draw shows the latest round outcome until the next weekly round opens (no multi-week archive).",
  ];
}

async function showMegaEntriesScreen(
  player: Player,
  context: MegaLotteryUIContext,
  view: MegaLotteryViewDetails
): Promise<"back" | "closed"> {
  const isOpen = isMegaRoundOpen(context.roundState);
  const statusLine = !isOpen
    ? context.roundState?.status === "DRAWN"
      ? "Draw completed"
      : context.roundState?.status === "CANCELLED"
        ? "Cancelled · 100% refunded"
        : "Sales closed"
    : view.quorumMet
      ? `Open · Quorum met (${view.distinctBuyerCount}/${view.quorumMin})`
      : `Open · Needs ${view.quorumMin} buyers (${view.distinctBuyerCount}/${view.quorumMin})`;

  const committed = view.userTickets * view.ticketPrice;
  const note =
    context.roundState?.status === "DRAWN"
      ? "Winnings credit directly to the winner's bank account."
      : context.roundState?.status === "CANCELLED"
        ? "Ticket payments were refunded to buyers' bank accounts."
        : "Entries register automatically; prizes and refunds pay to your bank.";

  const lines = [
    ...(context.roundState?.roundId ? [`Round: ${context.roundState.roundId}`] : []),
    `Status: ${statusLine}`,
    `Your entries: ${view.userTickets}/${view.maxTickets} (${committed.toLocaleString()} coins)`,
    `Remaining allowance: ${view.remainingAllowed} ticket${view.remainingAllowed === 1 ? "" : "s"}`,
    `Pot: ${view.pot} coins · Draw ${MEGA_DRAW_DAY} ${MEGA_DRAW_CLOCK} Chicago`,
    "",
    note,
  ];

  const res = await showMenu(player, {
    area: "Mega Lottery",
    screen: "My entries",
    theme: "crown",
    body: lines,
    buttons: [],
    exit: "back",
  });
  return res.kind === "selected" && res.id === "exit" ? "back" : "closed";
}

async function showMegaRulesScreen(player: Player): Promise<"back" | "closed"> {
  const res = await showMenu(player, {
    area: "Mega Lottery",
    screen: "Rules & refunds",
    theme: "crown",
    body: buildMegaRulesLines(),
    buttons: [],
    exit: "back",
  });
  return res.kind === "selected" && res.id === "exit" ? "back" : "closed";
}

async function confirmMegaTicketPurchase(
  player: Player,
  context: MegaLotteryUIContext,
  view: MegaLotteryViewDetails,
  count: number
): Promise<"confirmed" | "cancelled" | "closed" | "busy"> {
  const cost = count * view.ticketPrice;
  const lines = [
    ...(context.roundState?.roundId ? [`Round: ${context.roundState.roundId}`] : []),
    `Draw: ${MEGA_DRAW_DAY} ${MEGA_DRAW_CLOCK} Chicago`,
    `Tickets: ${count} (${count} × ${view.ticketPrice} coins)`,
    `Cost: ${cost} coins`,
    ...(context.playerBalance !== undefined
      ? [
          `Current balance: ${context.playerBalance.toLocaleString()} coins`,
          `Balance after purchase: ${(context.playerBalance - cost).toLocaleString()} coins`,
        ]
      : [`Current balance: Unavailable`]),
    `Your entries: ${view.userTickets}/${view.maxTickets} → ${view.userTickets + count}/${view.maxTickets}`,
    `Quorum: ${view.distinctBuyerCount}/${view.quorumMin} distinct buyers`,
    "",
    `Payment registers your entries automatically. If fewer than ${view.quorumMin} distinct buyers enter, 100% of ticket costs are refunded.`,
  ];

  const response: MessageFormResponse = await buildConfirm({
    area: "Confirm Mega entries",
    screen: "",
    theme: "crown",
    lines,
    confirmLabel: "Pay and enter",
  }).show(player);
  if (response.canceled || response.selection === undefined) {
    return response.cancelationReason === FormCancelationReason.UserBusy ||
      (response.cancelationReason as string | undefined) === "UserBusy"
      ? "busy"
      : "closed";
  }
  if (response.selection === 0) return "confirmed";
  if (response.selection === 1) return "cancelled";
  return "closed";
}

async function executeMegaTicketPurchase(
  player: Player,
  context: MegaLotteryUIContext,
  view: MegaLotteryViewDetails,
  count: number,
  sessionToken: number | undefined
): Promise<void> {
  if (!player.isValid || !SessionManager.isCurrent(player, sessionToken)) return;
  if (!isMegaRoundOpen(context.roundState)) {
    player.sendMessage("§e[Mega Lottery] Ticket sales are closed for this round.");
    return;
  }
  if (!Number.isSafeInteger(count) || count < 1 || count > view.remainingAllowed) {
    player.sendMessage("§e[Mega Lottery] Selected ticket quantity is no longer available.");
    return;
  }

  const cost = count * MEGA_TICKET_PRICE_COINS;
  if (context.playerBalance !== undefined && context.playerBalance < cost) {
    player.sendMessage(
      `§c[Mega Lottery] Insufficient funds: ${count} ticket${count > 1 ? "s cost" : " costs"} ${cost} coins (you have ${context.playerBalance}c).`
    );
    return;
  }

  if (!context.onBuyTickets) {
    player.sendMessage("§c[Mega Lottery] Service unavailable: ticket purchasing is currently offline.");
    return;
  }

  try {
    const bRes = await context.onBuyTickets(count);
    if (!player.isValid) return;
    if (bRes.success) {
      const roundTag = context.roundState?.roundId ? ` · Round ${context.roundState.roundId}` : "";
      const balTag =
        context.playerBalance !== undefined
          ? ` · Balance: ${(context.playerBalance - cost).toLocaleString()} coins`
          : "";
      player.sendMessage(
        `§a[Mega Lottery] Successfully purchased ${count} Mega Lottery ticket${count > 1 ? "s" : ""} for ${cost} coins! Entries: ${view.userTickets + count}/${view.maxTickets}${roundTag}${balTag}.`
      );
    } else {
      player.sendMessage(`§c[Mega Lottery] Purchase failed: ${bRes.error ?? "Unknown error"}`);
    }
  } catch (err) {
    if (player.isValid) {
      player.sendMessage(`§c[Mega Lottery] Purchase error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

/**
 * Opens the Saturday Mega Lottery UI. Returns "back" only when exit is "back" and Back was selected.
 */
export async function openMegaLotteryMenu(
  player: Player,
  context: MegaLotteryUIContext
): Promise<"back" | "closed"> {
  if (!player || !player.isValid) return "closed";

  if (!SessionManager.acquire(player, "mega_lottery_menu")) {
    player.sendMessage("§e[Mega Lottery] You already have an open menu.");
    return "closed";
  }

  const sessionToken = SessionManager.token(player);
  const current = () => player.isValid && SessionManager.isCurrent(player, sessionToken);
  try {
    const MAX_MEGA_STEPS = 50;
    for (let step = 0; step < MAX_MEGA_STEPS && current(); step++) {
      const view = getMegaLotteryStatusView(context.roundState, context.userTickets);
      const isOpen = isMegaRoundOpen(context.roundState);
      const purchasableCount = megaPurchasableCount(context, view);

      const ticketButtons: MenuButton<MegaMenuChoice>[] = Array.from(
        { length: purchasableCount },
        (_, idx) => {
          const count = idx + 1;
          return {
            id: `tickets:${count}` as const,
            label: `${count} ticket${count === 1 ? "" : "s"}`,
            detail: `${count * view.ticketPrice} coins`,
            icon: "textures/items/paper",
          };
        }
      );

      const buttons: MenuButton<MegaMenuChoice>[] = [
        ...ticketButtons,
        {
          id: "entries",
          label: "My entries",
          detail: `${view.userTickets}/${view.maxTickets} this round`,
          icon: "textures/items/book_enchanted",
        },
        {
          id: "rules",
          label: "Rules & refunds",
          detail: "Schedule, quorum & 100% refund",
          icon: "textures/items/book_normal",
        },
      ];

      const res = await showMenu(player, {
        area: "Saturday Mega Lottery",
        theme: "crown",
        body: [buildMegaMainBody(context, view, isOpen, purchasableCount)],
        buttons,
        exit: context.exit ?? "close",
      });
      if (res.kind !== "selected" || !current()) return "closed";
      if (res.id === "exit") return (context.exit ?? "close") === "back" ? "back" : "closed";

      if (res.id === "entries") {
        const nav = await showMegaEntriesScreen(player, context, view);
        if (nav !== "back" || !current()) return "closed";
        continue;
      }

      if (res.id === "rules") {
        const nav = await showMegaRulesScreen(player);
        if (nav !== "back" || !current()) return "closed";
        continue;
      }

      if (res.id.startsWith("tickets:")) {
        const count = Number(res.id.slice("tickets:".length));
        if (!Number.isSafeInteger(count) || count < 1 || count > purchasableCount) return "closed";
        const confirmation = await confirmMegaTicketPurchase(player, context, view, count);
        if (!current()) return "closed";
        if (confirmation === "cancelled") continue;
        if (confirmation !== "confirmed") return "closed";
        await executeMegaTicketPurchase(player, context, view, count, sessionToken);
        return "closed";
      }
      return "closed";
    }
    return "closed";
  } finally {
    if (SessionManager.isCurrent(player, sessionToken)) SessionManager.release(player);
  }
}

/**
 * Legacy Modal Form to select quantity of Mega Lottery tickets to buy (1 to remainingAllowed).
 * Retained for direct legacy callers; public menu flow uses stock ticket rows + confirmation.
 */
export async function openPurchaseMegaTicketsModal(
  player: Player,
  context: MegaLotteryUIContext
): Promise<void> {
  if (!player || !player.isValid) return;

  if (!SessionManager.acquire(player, "purchase_mega_tickets_modal")) {
    player.sendMessage("§e[Mega Lottery] You already have an open menu.");
    return;
  }

  const sessionToken = SessionManager.token(player);
  try {
    const view = getMegaLotteryStatusView(context.roundState, context.userTickets);
    if (view.remainingAllowed <= 0) {
      player.sendMessage(`§e[Mega Lottery] You have already purchased the maximum ${MEGA_MAX_TICKETS_PER_ACCOUNT} tickets for this round.`);
      return;
    }

    const options: string[] = [];
    for (let i = 1; i <= view.remainingAllowed; i++) {
      options.push(`${i} Ticket${i > 1 ? "s" : ""} (${i * MEGA_TICKET_PRICE_COINS} Coins)`);
    }

    const form = new ModalFormData()
      .title("Buy Mega Lottery Tickets")
      .dropdown("Select Quantity", options, { defaultValueIndex: 0 })
      .toggle("Acknowledge 100% refund policy if quorum fails", { defaultValue: true });

    const res: ModalFormResponse = await form.show(player);
    if (res.canceled || !res.formValues || !player.isValid || !SessionManager.isCurrent(player, sessionToken)) return;

    const index = Number(res.formValues[0]);
    if (!Number.isSafeInteger(index) || index < 0 || index >= view.remainingAllowed || res.formValues[1] !== true) {
      player.sendMessage("§eSelect a valid quantity and acknowledge the refund terms.");
      return;
    }
    const count = index + 1;
    await executeMegaTicketPurchase(player, context, view, count, sessionToken);
  } finally {
    if (SessionManager.isCurrent(player, sessionToken)) SessionManager.release(player);
  }
}

/**
 * Displays full rules and refund policy for Mega Lottery.
 */
export async function openMegaLotteryRulesView(
  player: Player,
  context: MegaLotteryUIContext
): Promise<void> {
  if (!player || !player.isValid) return;

  if (!SessionManager.acquire(player, "mega_rules_view")) {
    player.sendMessage("§e[Mega Lottery] You already have an open menu.");
    return;
  }

  const sessionToken = SessionManager.token(player);
  const current = () => player.isValid && SessionManager.isCurrent(player, sessionToken);
  try {
    const nav = await showMegaRulesScreen(player);
    if (nav === "back" && current()) {
      SessionManager.release(player);
      await openMegaLotteryMenu(player, context);
    }
  } finally {
    if (SessionManager.isCurrent(player, sessionToken)) SessionManager.release(player);
  }
}
