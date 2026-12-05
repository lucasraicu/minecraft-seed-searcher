import {showConfirm,showMenu} from './ui/menu.js';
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
  getWagerEconomics,
  type ColosseumMode,
  type StakeTier,
  type WagerEconomics,
} from "../core/colosseum_engine.js";
import {
  MEGA_PRIZE_COINS,
  MEGA_TICKET_PRICE_COINS,
  MEGA_MAX_TICKETS_PER_ACCOUNT,
  MEGA_QUORUM_ACCOUNTS,
  type MegaRoundState,
} from "../core/mega_lottery.js";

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
  readonly winnerPayout: number;
  readonly teamPurse?: number;
  readonly perPlayerShare?: number;
  readonly soloClutchPurse?: number;
  readonly rulesDisclaimer: string;
  readonly displayText: string;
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
  readonly onBuyTickets?: (count: number) => Promise<{ success: boolean; error?: string }>;
}

// ============================================================================
// Colosseum Duel Calculations & UI
// ============================================================================

/**
 * Computes exact wager economics and transparent fee & purse display:
 * 1v1:
 *   5c -> Pot 10c, Fee 1c, Winner 9c.
 *   10c -> Pot 20c, Fee 2c, Winner 18c.
 *   25c -> Pot 50c, Fee 5c, Winner 45c.
 * 2v2:
 *   5c -> Pot 20c, Fee 2c, Team Purse 18c (9c each).
 *   10c -> Pot 40c, Fee 4c, Team Purse 36c (18c each).
 *   25c -> Pot 100c, Fee 10c, Team Purse 90c (45c each).
 * Includes the mandatory disclaimer:
 * "Real deaths. Your remaining items stay in your owner-only gravestone. Arena XP is preserved. Respawn at the entrance, collect your items, and restore your previous home spawn. Eliminated fighters cannot rejoin."
 */
export function getColosseumWagerBreakdown(
  mode: ColosseumMode,
  stakeTier: StakeTier
): ColosseumWagerBreakdown {
  const econ: WagerEconomics = getWagerEconomics(mode, stakeTier);

  let displayText: string;
  if (mode === "1v1") {
    displayText =
      `1v1 (${stakeTier}c stake):\n` +
      `• Total Pot: ${econ.totalPot} coins (2 fighters × ${stakeTier}c)\n` +
      `• House Fee (10%): ${econ.houseFee} coin${econ.houseFee === 1 ? "" : "s"}\n` +
      `• Winner Takes: ${econ.normalPerWinnerPayout} coins\n\n` +
      `Rules: ${COLOSSEUM_RULES_DISCLAIMER}`;

    return {
      mode,
      stakeTier,
      totalPlayers: 2,
      totalPot: econ.totalPot,
      fee: econ.houseFee,
      winnerPayout: econ.normalPerWinnerPayout,
      rulesDisclaimer: COLOSSEUM_RULES_DISCLAIMER,
      displayText,
    };
  } else {
    displayText =
      `2v2 (${stakeTier}c stake):\n` +
      `• Total Pot: ${econ.totalPot} coins (4 fighters × ${stakeTier}c)\n` +
      `• House Fee (10%): ${econ.houseFee} coins\n` +
      `• Winning Team Purse: ${econ.netPurse} coins (${econ.normalPerWinnerPayout}c each)\n` +
      `• Solo Clutch Purse: ${econ.soloClutchPayout} coins (if partner disconnects)\n\n` +
      `Rules: ${COLOSSEUM_RULES_DISCLAIMER}`;

    return {
      mode,
      stakeTier,
      totalPlayers: 4,
      totalPot: econ.totalPot,
      fee: econ.houseFee,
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
 * Opens Modal Form for Colosseum Duel configuration (Mode + Stake Tier).
 */
export async function openColosseumDuelModal(
  player: Player,
  onSubmit?: (mode: ColosseumMode, stakeTier: StakeTier) => void | Promise<void>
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

  const sessionToken=SessionManager.token(player);
  const current=()=>player.isValid&&SessionManager.isCurrent(player,sessionToken);
  try {
    const modeOptions = ["1v1 Duel (2 fighters)", "2v2 Team Battle (4 fighters)"];
    const stakeOptions = [
      "5 Coins (1v1: Pot 10c/Win 9c | 2v2: Pot 20c/Purse 18c)",
      "10 Coins (1v1: Pot 20c/Win 18c | 2v2: Pot 40c/Purse 36c)",
      "25 Coins (1v1: Pot 50c/Win 45c | 2v2: Pot 100c/Purse 90c)",
    ];

    const form = new ModalFormData()
      .title("Colosseum Duel Setup")
      .dropdown("Select Duel Mode", modeOptions, { defaultValueIndex: 0 })
      .dropdown("Select Stake Tier", stakeOptions, { defaultValueIndex: 0 })
      .toggle("I understand that gear wears and remaining items go to my gravestone", { defaultValue: false });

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

    if (onSubmit) {
      try {
        await onSubmit(mode, stakeTier);
      } catch (err) {
        player.sendMessage(`§c[Colosseum] Queue error: ${err instanceof Error ? err.message : String(err)}`);
      }
    } else {
      player.sendMessage("§c[Colosseum] Service unavailable: matchmaking queue is currently offline.");
    }

    return {
      canceled: false,
      mode,
      stakeTier,
      breakdown,
    };
  } finally {
    if(SessionManager.isCurrent(player,sessionToken))SessionManager.release(player);
  }
}

/**
 * Opens the main Colosseum hub action menu.
 */
export async function openColosseumMainMenu(
  player: Player,
  options?: {
    balance?: number;
    onQueue?: (mode: ColosseumMode, stakeTier: StakeTier) => void | Promise<void>;
  }
): Promise<void> {
  if (!player || !player.isValid) return;

  if (!SessionManager.acquire(player, "colosseum_main_menu")) {
    player.sendMessage("§e[Colosseum] You already have an open menu.");
    return;
  }

  const sessionToken=SessionManager.token(player);
  const current=()=>player.isValid&&SessionManager.isCurrent(player,sessionToken);
  try {
    const balText =
      options?.balance !== undefined
        ? `§7Your Balance: §6${options.balance.toLocaleString()} coins\n\n`
        : `§7Your Balance: §eUnavailable\n\n`;

    const body =
      `§6⚔ The Imperial Colosseum ⚔\n` +
      `§7Gladiatorial combat arena. Rated matches grant Glory Elo.\n` +
      balText +
      `§eRules & Safeguards:\n` +
      `§fUse your own gear; normal wear applies. Normal potion effects may carry in, and potions and golden apples are allowed during play. Wilderness streak powers stay disabled.\n` +
      `§fSpectators may throw any potion, including harmful ones. Their direct attacks and arrows remain blocked.\n` +
      `§f${COLOSSEUM_RULES_DISCLAIMER}\n\n` +
      `§7Choose a wager tier or configure custom duel:`;

    const res=await showMenu(player,{area:'Imperial Colosseum',body:[body],exit:'close',buttons:[
      {id:'solo',label:'1v1 Duel (10c Stake)',detail:'Pot 20c | Fee 2c | Winner 18c',icon:'textures/items/iron_sword'},
      {id:'pairs',label:'2v2 Team Battle (10c Stake)',detail:'Pot 40c | Fee 4c | Team 36c (18c ea)',icon:'textures/items/gold_sword'},
      {id:'custom',label:'Configure Custom Duel',detail:'Choose 1v1/2v2 and 5c/10c/25c'},
      {id:'rules',label:'View All Stake Tiers & Purses',icon:'textures/items/book_normal'}]});
    if(res.kind!=='selected'||!current())return;
    if (res.id === 'solo') {
      if (options?.onQueue) {
        try {
          await options.onQueue("1v1", 10);
        } catch (err) {
          player.sendMessage(`§c[Colosseum] Queue error: ${err instanceof Error ? err.message : String(err)}`);
        }
      } else {
        player.sendMessage("§c[Colosseum] Service unavailable: matchmaking queue is currently offline.");
      }
    } else if (res.id === 'pairs') {
      if (options?.onQueue) {
        try {
          await options.onQueue("2v2", 10);
        } catch (err) {
          player.sendMessage(`§c[Colosseum] Queue error: ${err instanceof Error ? err.message : String(err)}`);
        }
      } else {
        player.sendMessage("§c[Colosseum] Service unavailable: matchmaking queue is currently offline.");
      }
    } else if (res.id === 'custom') {
      SessionManager.release(player);
      await openColosseumDuelModal(player, options?.onQueue);
    } else if (res.id === 'rules') {
      SessionManager.release(player);
      await openColosseumEconomicsView(player, options);
    }
  } finally {
    if(SessionManager.isCurrent(player,sessionToken))SessionManager.release(player);
  }
}

/**
 * Displays full breakdown of all Colosseum stake tiers.
 */
export async function openColosseumEconomicsView(player: Player, options?: Parameters<typeof openColosseumMainMenu>[1]): Promise<void> {
  if (!player || !player.isValid) return;

  if (!SessionManager.acquire(player, "colosseum_econ_view")) {
    player.sendMessage("§e[Colosseum] You already have an open menu.");
    return;
  }

  const sessionToken=SessionManager.token(player);
  const current=()=>player.isValid&&SessionManager.isCurrent(player,sessionToken);
  try {
    const b1_5 = getColosseumWagerBreakdown("1v1", 5);
    const b1_10 = getColosseumWagerBreakdown("1v1", 10);
    const b1_25 = getColosseumWagerBreakdown("1v1", 25);

    const b2_5 = getColosseumWagerBreakdown("2v2", 5);
    const b2_10 = getColosseumWagerBreakdown("2v2", 10);
    const b2_25 = getColosseumWagerBreakdown("2v2", 25);

    const body =
      `§6⚔ Colosseum Economics & Purses ⚔\n\n` +
      `§e1v1 Wager Purses (House Fee 10%):\n` +
      `§7• 5c Stake:  Pot §f10c §7| Fee §c1c §7| Winner §a9c\n` +
      `§7• 10c Stake: Pot §f20c §7| Fee §c2c §7| Winner §a18c\n` +
      `§7• 25c Stake: Pot §f50c §7| Fee §c5c §7| Winner §a45c\n\n` +
      `§e2v2 Wager Purses (House Fee 10%):\n` +
      `§7• 5c Stake:  Pot §f20c §7| Fee §c2c §7| Team §a18c §7(9c each)\n` +
      `§7• 10c Stake: Pot §f40c §7| Fee §c4c §7| Team §a36c §7(18c each)\n` +
      `§7• 25c Stake: Pot §f100c §7| Fee §c10c §7| Team §a90c §7(45c each)\n\n` +
      `§eSolo Clutch Rule:\n` +
      `§7If your 2v2 partner disconnects and you win 1v2, you take the FULL 90% team purse!\n\n` +
      `§eSafety Guarantee:\n` +
      `§f${COLOSSEUM_RULES_DISCLAIMER}`;

    const res=await showMenu(player,{area:'Colosseum Wager Economics',body:[body],buttons:[{id:'back',label:'Back to Colosseum',icon:'textures/ui/arrow_left'}],exit:'close'});
    if(res.kind==='selected'&&res.id==='back'&&current()){
      SessionManager.release(player);
      await openColosseumMainMenu(player, options);
    }
  } finally {
    if(SessionManager.isCurrent(player,sessionToken))SessionManager.release(player);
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
  const userTickets = Math.min(maxTickets, Math.max(0, userTicketCount));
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
    drawScheduleText: "Saturday 22:00 America/Chicago",
  };
}

/**
 * Opens the Saturday Mega Lottery UI.
 */
export async function openMegaLotteryMenu(
  player: Player,
  context: MegaLotteryUIContext
): Promise<void> {
  if (!player || !player.isValid) return;

  if (!SessionManager.acquire(player, "mega_lottery_menu")) {
    player.sendMessage("§e[Mega Lottery] You already have an open menu.");
    return;
  }

  const sessionToken=SessionManager.token(player);
  const current=()=>player.isValid&&SessionManager.isCurrent(player,sessionToken);
  try {
    const view = getMegaLotteryStatusView(context.roundState, context.userTickets);
    const balText =
      context.playerBalance !== undefined
        ? `§6${context.playerBalance.toLocaleString()} coins`
        : `§eUnavailable`;

    

    const body =
      `§6${view.pot} coins§r · Saturday draw\n${view.drawScheduleText}\n\n` +
      `Your entries · ${view.userTickets}/${view.maxTickets}\nYour Balance: ${balText}§r\n` +
      `Players entered · ${view.distinctBuyerCount}/${view.quorumMin} needed\n\n` +
      (view.quorumMet?'Enough players have entered for the draw.':'If fewer than three players enter, everyone receives a full refund.');
    const full=view.remainingAllowed===0,poor=context.playerBalance!==undefined&&context.playerBalance<view.ticketPrice;
    const res=await showMenu(player,{area:'Saturday Mega Lottery',exit:'close',body:[body],buttons:[
      {id:full||poor?'locked':'buy',label:full?'All 3 tickets purchased':poor?'Need 10 coins to enter':'Buy Tickets (10c each)',
       detail:full?'Ticket limit per round':poor?'Deposit diamonds at teller':'Purchase up to '+view.remainingAllowed+' tickets',icon:full||poor?'textures/ui/lock':'textures/items/paper'},
      {id:'rules',label:'Lottery Rules & Refund Terms',detail:'Draw and refund times',icon:'textures/items/book_normal'}]});
    if(res.kind!=='selected'||!current())return;
    if(res.id==='buy'){
      SessionManager.release(player);
      await openPurchaseMegaTicketsModal(player, context);
    } else if (res.id==='rules') {
      SessionManager.release(player);
      await openMegaLotteryRulesView(player, context);
    }
  } finally {
    if(SessionManager.isCurrent(player,sessionToken))SessionManager.release(player);
  }
}

/**
 * Opens Modal Form to select quantity of Mega Lottery tickets to buy (1 to remainingAllowed).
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

  const sessionToken=SessionManager.token(player);
  try {
    const view = getMegaLotteryStatusView(context.roundState, context.userTickets);
    if (view.remainingAllowed <= 0) {
      player.sendMessage("§e[Mega Lottery] You have already purchased the maximum 3 tickets for this round.");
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
    if (res.canceled || !res.formValues || !player.isValid||!SessionManager.isCurrent(player,sessionToken)) return;

    const index=Number(res.formValues[0]);
    if(!Number.isSafeInteger(index)||index<0||index>=view.remainingAllowed||res.formValues[1]!==true){player.sendMessage('§eSelect a valid quantity and acknowledge the refund terms.');return;}
    const count = index + 1;
    const cost = count * MEGA_TICKET_PRICE_COINS;

    if (context.playerBalance !== undefined && context.playerBalance < cost) {
      player.sendMessage(`§c[Mega Lottery] Insufficient funds: ${count} ticket${count > 1 ? "s cost" : " costs"} ${cost} coins (you have ${context.playerBalance}c).`);
      return;
    }

    if (context.onBuyTickets) {
      try {
        const bRes = await context.onBuyTickets(count);
        if (bRes.success) {
          player.sendMessage(`§a[Mega Lottery] Successfully purchased ${count} Mega Lottery ticket${count > 1 ? "s" : ""} for ${cost} coins!`);
        } else {
          player.sendMessage(`§c[Mega Lottery] Purchase failed: ${bRes.error ?? "Unknown error"}`);
        }
      } catch (err) {
        player.sendMessage(`§c[Mega Lottery] Purchase error: ${err instanceof Error ? err.message : String(err)}`);
      }
    } else {
      player.sendMessage("§c[Mega Lottery] Service unavailable: ticket purchasing is currently offline.");
    }
  } finally {
    if(SessionManager.isCurrent(player,sessionToken))SessionManager.release(player);
  }
}

/**
 * Displays full rules and quorum policy for Mega Lottery.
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

  const sessionToken=SessionManager.token(player);
  const current=()=>player.isValid&&SessionManager.isCurrent(player,sessionToken);
  try {
    const body =
      `§6★ Mega Lottery Rules & Quorum Guarantee ★\n\n` +
      `§e1. Weekly Jackpot Schedule:\n` +
      `• Ticket sales open Sunday 00:00:00 Chicago.\n` +
      `• Ticket sales close Saturday 21:59:59 Chicago.\n` +
      `• Draw evaluated Saturday 22:00:00 Chicago.\n\n` +
      `§e2. Pricing & Account Limits:\n` +
      `• Ticket Price: Exactly 10 Coins.\n` +
      `• Account Limit: Maximum 3 tickets per player account per round.\n\n` +
      `§e3. Quorum Requirements:\n` +
      `• Quorum requires at least 3 distinct buyer accounts.\n` +
      `• If Quorum Met (≥3 buyers): Exactly 1 winning ticket is uniformly drawn. Winner receives 200 Coins from Royal Treasury.\n` +
      `• If Quorum Fails (<3 buyers): Round is cancelled immediately. 100% of all ticket payments are refunded to buyers. NO rollover, NO postponement.`;

    const res=await showMenu(player,{area:'Mega Lottery Rules',body:[body],buttons:[{id:'back',label:'Back to Mega Lottery',icon:'textures/ui/arrow_left'}],exit:'close'});
    if(res.kind==='selected'&&res.id==='back'&&current()){
      SessionManager.release(player);
      await openMegaLotteryMenu(player, context);
    }
  } finally {
    if(SessionManager.isCurrent(player,sessionToken))SessionManager.release(player);
  }
}
