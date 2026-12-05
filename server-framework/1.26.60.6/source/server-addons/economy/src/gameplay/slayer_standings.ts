import { showMenu, showProfileCard } from './ui/menu.js';
/**
 * Central Bank & Player Economy — Authoritative Slayer & Glory Elo Standings
 *
 * Implements:
 * 1. Slayer Leaderboard: Authoritative ranking using ONLY eligible wilderness bounty kills.
 *    Best streak permanently retained. Crown icon 👑 on top rank. Offline accounts included.
 *    Equal rank ties (e.g. T-#1, T-#2).
 * 2. Glory Elo Leaderboard: Arena-only rating (starting 1000, floor 500). Distinct from
 *    Slayer and Wealth rankings. Equal rank ties and Crown icon 👑 on top rank.
 * 3. Sanitized Public Announcements:
 *    - Sanitized player display names (strips formatting tags, blocks command injection).
 *    - 5-Kill Rampage: §c[RAMPAGE] <Player> is on a 5-Kill Rampage! A 50-Coin Civic Bounty has been issued!
 *    - 10-Kill Ascension: §6[ASCENSION] <Player> has achieved a 10-Kill Gladiator Ascension! Awarded 200 Coins from Royal Treasury!
 *    - Bounty Claim: §a[BOUNTY] <Hunter> has claimed the <Amount> Coin bounty on <Target>!
 *    - Mega Lottery Winner: §6[MEGA LOTTERY] <Winner> has won the 200 Coin Saturday Mega Jackpot!
 * 4. Harmless Audio & Particle Triggers:
 *    - Safe auditory/visual celebratory feedback (random.orb, random.levelup, ui.toast.challenge_complete,
 *      minecraft:totem_particle, minecraft:villager_happy).
 *    - Strictly ZERO player damage, ZERO fire ticks/blocks, ZERO explosion blocks.
 *    - Fully defensive: API absence or exceptions never throw or impact gameplay/finances.
 */

import { world, type Player } from "@minecraft/server";
import { ActionFormData, type ActionFormResponse } from "@minecraft/server-ui";
import { SessionManager } from "./validation.js";

// ============================================================================
// Authoritative Constants
// ============================================================================

export const STARTING_GLORY_ELO = 1000;
export const GLORY_ELO_FLOOR = 500;

export const RAMPAGE_STREAK_THRESHOLD = 5;
export const ASCENSION_STREAK_THRESHOLD = 10;

export const CIVIC_BOUNTY_REWARD = 50;
export const ASCENSION_TREASURY_REWARD = 200;
export const MEGA_JACKPOT_REWARD = 200;

export const CROWN_ICON = "👑";

export const RAMPAGE_ANNOUNCEMENT_TEMPLATE =
  "§c[RAMPAGE] {player} is on a 5-Kill Rampage! A 50-Coin Civic Bounty has been issued!";
export const ASCENSION_ANNOUNCEMENT_TEMPLATE =
  "§6[ASCENSION] {player} has achieved a 10-Kill Gladiator Ascension! Awarded 200 Coins from Royal Treasury!";
export const BOUNTY_CLAIM_ANNOUNCEMENT_TEMPLATE =
  "§a[BOUNTY] {hunter} has claimed the {amount} Coin bounty on {target}!";
export const MEGA_LOTTERY_WINNER_ANNOUNCEMENT_TEMPLATE =
  "§6[MEGA LOTTERY] {winner} has won the {amount} Coin Saturday Mega Jackpot!";

export const STANDINGS_CACHE_TTL_MS = 15_000;

// ============================================================================
// Types & Domain Models
// ============================================================================

export interface PlayerSlayerRecord {
  readonly accountId: string;
  readonly displayName?: string;
  readonly slayerKillsTotal: number;
  readonly killStreakBest?: number;
  readonly currentStreak?: number;
  readonly totalAscensions?: number;
  readonly isOnline?: boolean;
}

export interface PlayerGloryEloRecord {
  readonly accountId: string;
  readonly displayName?: string;
  readonly gloryElo: number;
  readonly matchesPlayed?: number;
  readonly wins?: number;
  readonly losses?: number;
  readonly draws?: number;
  readonly isOnline?: boolean;
}

export interface GloryLeaderboardOptions {
  readonly page?: number;
  readonly viewerAccountId?: string;
  readonly viewerName?: string;
  readonly exit?: "back" | "close";
  readonly onBack?: () => void | Promise<void>;
  readonly valid?: () => boolean;
}

export interface SlayerLeaderboardEntry {
  readonly rank: number;
  readonly isTied: boolean;
  readonly rankDisplay: string;
  readonly accountId: string;
  readonly displayName: string;
  readonly slayerKillsTotal: number;
  readonly killStreakBest: number;
  readonly currentStreak: number;
  readonly totalAscensions: number;
}

export interface GloryEloLeaderboardEntry {
  readonly rank: number;
  readonly isTied: boolean;
  readonly rankDisplay: string;
  readonly accountId: string;
  readonly displayName: string;
  readonly gloryElo: number;
  readonly matchesPlayed: number;
  readonly wins: number;
  readonly losses: number;
  readonly draws: number;
}

export interface CachedSlayerStandings {
  readonly timestamp: number;
  readonly totalSlayers: number;
  readonly totalWildernessKills: number;
  readonly topBestStreak: number;
  readonly entries: readonly SlayerLeaderboardEntry[];
}

export interface CachedGloryEloStandings {
  readonly timestamp: number;
  readonly totalGladiators: number;
  readonly averageElo: number;
  readonly topElo: number;
  readonly entries: readonly GloryEloLeaderboardEntry[];
}

export interface HarmlessFeedbackOptions {
  readonly sound?: string;
  readonly pitch?: number;
  readonly volume?: number;
  readonly particle?: string;
  readonly particleCount?: number;
}

export interface BroadcastPort {
  broadcast(message: string): void;
}

// In-memory standings cache
let cachedSlayerStandings: CachedSlayerStandings | undefined;
let cachedGloryEloStandings: CachedGloryEloStandings | undefined;

/**
 * Resets standings caches (used for isolated unit testing).
 */
export function resetStandingsCacheForTesting(): void {
  cachedSlayerStandings = undefined;
  cachedGloryEloStandings = undefined;
}

// ============================================================================
// Sanitization & Security
// ============================================================================

/**
 * Strips Minecraft formatting codes, control characters, and dangerous command
 * injection characters from display names. Ensures surrogate-safe string truncation.
 */
export function sanitizePlayerDisplayName(
  rawName: string | undefined | null,
  maxLength = 24
): string {
  if (rawName === undefined || rawName === null) return "Unknown";
  let s = String(rawName);

  // 1. Strip Minecraft color/formatting codes (§0-§f, §k-§r)
  s = s.replace(/§[0-9a-fk-or]/gi, "");

  // 2. Strip command injection characters and dangerous symbols
  // Disallow / (slash command start), @ (selectors @a, @p), " and ' (quote injection),
  // ; (command separator), \ (escape), ` (backticks), $ (variable interpolation)
  s = s.replace(/[/@"'`\\;$<>]/g, "");

  // 3. Strip control characters and unprintable ASCII/Unicode controls
  s = s.replace(/[\x00-\x1F\x7F-\x9F]/g, " ");

  // 4. Collapse whitespace
  s = s.replace(/\s+/g, " ").trim();

  if (s.length === 0) return "Unknown";

  // 5. Surrogate-safe truncation
  if (s.length > maxLength) {
    const code = s.charCodeAt(maxLength - 1);
    if (code >= 0xd800 && code <= 0xdbff) {
      s = s.slice(0, maxLength - 1);
    } else {
      s = s.slice(0, maxLength);
    }
  }

  return s.length > 0 ? s : "Unknown";
}

// ============================================================================
// Announcement Formatting & Broadcasting
// ============================================================================

/**
 * Formats 5-Kill Rampage public announcement.
 */
export function formatRampageAnnouncement(player: string): string {
  const sanitized = sanitizePlayerDisplayName(player);
  return RAMPAGE_ANNOUNCEMENT_TEMPLATE.replace("{player}", sanitized);
}

/**
 * Formats 10-Kill Ascension public announcement.
 */
export function formatAscensionAnnouncement(player: string): string {
  const sanitized = sanitizePlayerDisplayName(player);
  return ASCENSION_ANNOUNCEMENT_TEMPLATE.replace("{player}", sanitized);
}

/**
 * Formats Bounty Claim public announcement.
 */
export function formatBountyClaimAnnouncement(
  hunter: string,
  target: string,
  amount: number
): string {
  const sanitizedHunter = sanitizePlayerDisplayName(hunter);
  const sanitizedTarget = sanitizePlayerDisplayName(target);
  const safeAmount = Math.max(0, Math.floor(amount));
  return BOUNTY_CLAIM_ANNOUNCEMENT_TEMPLATE
    .replace("{hunter}", sanitizedHunter)
    .replace("{amount}", safeAmount.toString())
    .replace("{target}", sanitizedTarget);
}

/**
 * Formats Saturday Mega Lottery Winner public announcement.
 */
export function formatMegaLotteryWinnerAnnouncement(
  winner: string,
  amount = MEGA_JACKPOT_REWARD
): string {
  const sanitizedWinner = sanitizePlayerDisplayName(winner);
  const safeAmount = Math.max(0, Math.floor(amount));
  return MEGA_LOTTERY_WINNER_ANNOUNCEMENT_TEMPLATE
    .replace("{winner}", sanitizedWinner)
    .replace("{amount}", safeAmount.toString());
}

/**
 * Broadcasts an announcement to all online players via the provided port or world.sendMessage.
 */
export function broadcastAnnouncement(
  message: string,
  broadcastPort?: BroadcastPort
): void {
  try {
    if (broadcastPort && typeof broadcastPort.broadcast === "function") {
      broadcastPort.broadcast(message);
      return;
    }

    if (world && typeof (world as any).sendMessage === "function") {
      (world as any).sendMessage(message);
    }
  } catch {
    // Non-fatal broadcast failure
  }
}

export function broadcastRampage(
  player: string,
  broadcastPort?: BroadcastPort
): string {
  const msg = formatRampageAnnouncement(player);
  broadcastAnnouncement(msg, broadcastPort);
  return msg;
}

export function broadcastAscension(
  player: string,
  broadcastPort?: BroadcastPort
): string {
  const msg = formatAscensionAnnouncement(player);
  broadcastAnnouncement(msg, broadcastPort);
  return msg;
}

export function broadcastBountyClaim(
  hunter: string,
  target: string,
  amount: number,
  broadcastPort?: BroadcastPort
): string {
  const msg = formatBountyClaimAnnouncement(hunter, target, amount);
  broadcastAnnouncement(msg, broadcastPort);
  return msg;
}

export function broadcastMegaLotteryWinner(
  winner: string,
  amount = MEGA_JACKPOT_REWARD,
  broadcastPort?: BroadcastPort
): string {
  const msg = formatMegaLotteryWinnerAnnouncement(winner, amount);
  broadcastAnnouncement(msg, broadcastPort);
  return msg;
}

// ============================================================================
// Harmless Audio & Particle Triggers
// ============================================================================

/**
 * Safely plays audio and/or particle feedback on a player without causing damage,
 * fire ticks, or explosions.
 */
export function triggerHarmlessAudioParticle(
  player: any,
  options: HarmlessFeedbackOptions
): boolean {
  if (!player || player.isValid === false) return false;

  let triggered = false;

  try {
    // 1. Audio playback (catch all errors)
    if (options.sound && typeof player.playSound === "function") {
      player.playSound(options.sound, {
        pitch: options.pitch ?? 1.0,
        volume: options.volume ?? 1.0,
      });
      triggered = true;
    }

    // 2. Particle emission (catch all errors)
    if (options.particle && player.dimension && typeof player.dimension.spawnParticle === "function") {
      const loc = player.location ?? { x: 0, y: 0, z: 0 };
      const count = Math.min(Math.max(1, options.particleCount ?? 1), 20);
      for (let i = 0; i < count; i++) {
        player.dimension.spawnParticle(options.particle, loc);
      }
      triggered = true;
    }
  } catch {
    return false;
  }

  return triggered;
}

export function triggerRampageFeedback(player: any): boolean {
  return triggerHarmlessAudioParticle(player, {
    sound: "raid.horn",
    pitch: 1.0,
    volume: 1.0,
    particle: "minecraft:villager_happy",
    particleCount: 5,
  });
}

export function triggerAscensionFeedback(player: any): boolean {
  return triggerHarmlessAudioParticle(player, {
    sound: "ui.toast.challenge_complete",
    pitch: 1.2,
    volume: 1.0,
    particle: "minecraft:totem_particle",
    particleCount: 15,
  });
}

export function triggerBountyClaimFeedback(player: any): boolean {
  return triggerHarmlessAudioParticle(player, {
    sound: "random.orb",
    pitch: 1.0,
    volume: 1.0,
    particle: "minecraft:villager_happy",
    particleCount: 6,
  });
}

export function triggerMegaLotteryWinnerFeedback(player: any): boolean {
  return triggerHarmlessAudioParticle(player, {
    sound: "random.levelup",
    pitch: 1.0,
    volume: 1.0,
    particle: "minecraft:totem_particle",
    particleCount: 15,
  });
}

// ============================================================================
// Authoritative Leaderboard Calculations
// ============================================================================

/**
 * Computes authoritative Slayer standings.
 *
 * SPECIFICATION RULES:
 * 1. ONLY eligible wilderness bounty kills are counted (slayerKillsTotal).
 * 2. Best streak is permanently retained (killStreakBest).
 * 3. Crown icon 👑 is placed on the top rank (rank === 1).
 * 4. Offline accounts are included.
 * 5. Equal rank ties receive shared competition ranking with "T-" prefix (e.g. 👑 T-#1, T-#2).
 * 6. Sorting priority:
 *    - slayerKillsTotal descending
 *    - killStreakBest descending
 *    - totalAscensions descending
 *    - accountId ascending (deterministic stable tie-break)
 */
export function computeSlayerLeaderboard(
  records: readonly PlayerSlayerRecord[]
): SlayerLeaderboardEntry[] {
  // Defensive copy & normalization
  const validRecords = records.filter(
    (r) => r && typeof r.accountId === "string" && r.accountId.trim().length > 0
  );

  const sorted = [...validRecords].sort((a, b) => {
    const killsDiff = (b.slayerKillsTotal ?? 0) - (a.slayerKillsTotal ?? 0);
    if (killsDiff !== 0) return killsDiff;

    const streakDiff = (b.killStreakBest ?? 0) - (a.killStreakBest ?? 0);
    if (streakDiff !== 0) return streakDiff;

    const ascDiff = (b.totalAscensions ?? 0) - (a.totalAscensions ?? 0);
    if (ascDiff !== 0) return ascDiff;

    return a.accountId.localeCompare(b.accountId);
  });

  if (sorted.length === 0) return [];

  // Determine ranks & ties
  // Two players are tied if both slayerKillsTotal and killStreakBest are identical
  const ranks: number[] = new Array(sorted.length);
  const isTied: boolean[] = new Array(sorted.length).fill(false);

  let currentRank = 1;
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0) {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      const isIdentical =
        (curr.slayerKillsTotal ?? 0) === (prev.slayerKillsTotal ?? 0) &&
        (curr.killStreakBest ?? 0) === (prev.killStreakBest ?? 0);

      if (!isIdentical) {
        currentRank = i + 1; // 1224 competition ranking
      } else {
        isTied[i - 1] = true;
        isTied[i] = true;
      }
    }
    ranks[i] = currentRank;
  }

  // Second pass: propagate tie flags across all contiguous group members
  for (let i = 1; i < sorted.length; i++) {
    if (ranks[i] === ranks[i - 1]) {
      isTied[i] = true;
      isTied[i - 1] = true;
    }
  }

  return sorted.map((rec, i) => {
    const rank = ranks[i];
    const tied = isTied[i];
    const isTop = rank === 1;

    let rankDisplay = `#${rank}`;
    if (tied) {
      rankDisplay = `T-#${rank}`;
    }
    if (isTop) {
      rankDisplay = `${CROWN_ICON} ${rankDisplay}`;
    }

    return {
      rank,
      isTied: tied,
      rankDisplay,
      accountId: rec.accountId,
      displayName: sanitizePlayerDisplayName(rec.displayName || rec.accountId),
      slayerKillsTotal: Math.max(0, rec.slayerKillsTotal ?? 0),
      killStreakBest: Math.max(0, rec.killStreakBest ?? 0),
      currentStreak: Math.max(0, rec.currentStreak ?? 0),
      totalAscensions: Math.max(0, rec.totalAscensions ?? 0),
    };
  });
}

function normalizeGloryRecordStats(r: PlayerGloryEloRecord): {
  wins: number;
  losses: number;
  draws: number;
  matchesPlayed: number;
} {
  const wins = Math.max(0, Math.floor(r.wins ?? 0));
  const losses = Math.max(0, Math.floor(r.losses ?? 0));
  const recordedMatches =
    r.matchesPlayed !== undefined ? Math.max(0, Math.floor(r.matchesPlayed)) : undefined;
  const draws =
    r.draws !== undefined
      ? Math.max(0, Math.floor(r.draws))
      : Math.max(0, (recordedMatches ?? 0) - wins - losses);
  const matchesPlayed =
    recordedMatches !== undefined
      ? Math.max(recordedMatches, wins + losses + draws)
      : wins + losses + draws;
  return { wins, losses, draws, matchesPlayed };
}

/**
 * Computes authoritative Glory Elo standings.
 *
 * SPECIFICATION RULES:
 * 1. Arena-only ratings (starting 1000, floor 500).
 * 2. Distinct from Slayer and Wealth rankings; zero-match records are excluded.
 * 3. Offline accounts with completed arena matches are included.
 * 4. Equal rank ties receive shared ranking with "T-" prefix.
 * 5. Crown icon 👑 is placed on the top rank (rank === 1).
 * 6. Sorting priority:
 *    - gloryElo descending
 *    - wins descending
 *    - matchesPlayed ascending
 *    - accountId ascending
 */
export function computeGloryEloLeaderboard(
  records: readonly PlayerGloryEloRecord[]
): GloryEloLeaderboardEntry[] {
  const normalized = records
    .filter((r) => r && typeof r.accountId === "string" && r.accountId.trim().length > 0)
    .map((record) => ({ record, stats: normalizeGloryRecordStats(record) }))
    .filter(({ stats }) => stats.matchesPlayed > 0);

  const sorted = [...normalized].sort((a, b) => {
    const eloA = Math.max(GLORY_ELO_FLOOR, a.record.gloryElo ?? STARTING_GLORY_ELO);
    const eloB = Math.max(GLORY_ELO_FLOOR, b.record.gloryElo ?? STARTING_GLORY_ELO);
    const eloDiff = eloB - eloA;
    if (eloDiff !== 0) return eloDiff;

    const winsDiff = b.stats.wins - a.stats.wins;
    if (winsDiff !== 0) return winsDiff;

    const matchesDiff = a.stats.matchesPlayed - b.stats.matchesPlayed;
    if (matchesDiff !== 0) return matchesDiff;

    return a.record.accountId.localeCompare(b.record.accountId);
  });

  if (sorted.length === 0) return [];

  const ranks: number[] = new Array(sorted.length);
  const isTied: boolean[] = new Array(sorted.length).fill(false);

  let currentRank = 1;
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0) {
      const prevElo = Math.max(GLORY_ELO_FLOOR, sorted[i - 1].record.gloryElo ?? STARTING_GLORY_ELO);
      const currElo = Math.max(GLORY_ELO_FLOOR, sorted[i].record.gloryElo ?? STARTING_GLORY_ELO);

      if (currElo !== prevElo) {
        currentRank = i + 1;
      } else {
        isTied[i - 1] = true;
        isTied[i] = true;
      }
    }
    ranks[i] = currentRank;
  }

  for (let i = 1; i < sorted.length; i++) {
    if (ranks[i] === ranks[i - 1]) {
      isTied[i] = true;
      isTied[i - 1] = true;
    }
  }

  return sorted.map(({ record: rec, stats }, i) => {
    const rank = ranks[i];
    const tied = isTied[i];
    const isTop = rank === 1;

    let rankDisplay = `#${rank}`;
    if (tied) {
      rankDisplay = `T-#${rank}`;
    }
    if (isTop) {
      rankDisplay = `${CROWN_ICON} ${rankDisplay}`;
    }

    return {
      rank,
      isTied: tied,
      rankDisplay,
      accountId: rec.accountId,
      displayName: sanitizePlayerDisplayName(rec.displayName || rec.accountId),
      gloryElo: Math.max(GLORY_ELO_FLOOR, rec.gloryElo ?? STARTING_GLORY_ELO),
      matchesPlayed: stats.matchesPlayed,
      wins: stats.wins,
      losses: stats.losses,
      draws: stats.draws,
    };
  });
}

/**
 * Retrieves cached Slayer standings or recomputes them if stale.
 */
export function getSlayerStandingsCached(
  records: readonly PlayerSlayerRecord[],
  refresh = false
): CachedSlayerStandings {
  const now = Date.now();
  if (
    !refresh &&
    cachedSlayerStandings &&
    now - cachedSlayerStandings.timestamp < STANDINGS_CACHE_TTL_MS
  ) {
    return cachedSlayerStandings;
  }

  const entries = computeSlayerLeaderboard(records);
  let totalKills = 0;
  let topStreak = 0;

  for (const e of entries) {
    totalKills += e.slayerKillsTotal;
    if (e.killStreakBest > topStreak) {
      topStreak = e.killStreakBest;
    }
  }

  cachedSlayerStandings = {
    timestamp: now,
    totalSlayers: entries.length,
    totalWildernessKills: totalKills,
    topBestStreak: topStreak,
    entries,
  };

  return cachedSlayerStandings;
}

/**
 * Retrieves cached Glory Elo standings or recomputes them if stale.
 */
export function getGloryEloStandingsCached(
  records: readonly PlayerGloryEloRecord[],
  refresh = false
): CachedGloryEloStandings {
  const now = Date.now();
  if (
    !refresh &&
    cachedGloryEloStandings &&
    now - cachedGloryEloStandings.timestamp < STANDINGS_CACHE_TTL_MS
  ) {
    return cachedGloryEloStandings;
  }

  const entries = computeGloryEloLeaderboard(records);
  let totalElo = 0;
  let maxElo = GLORY_ELO_FLOOR;

  for (const e of entries) {
    totalElo += e.gloryElo;
    if (e.gloryElo > maxElo) {
      maxElo = e.gloryElo;
    }
  }

  const averageElo = entries.length > 0 ? Math.round(totalElo / entries.length) : STARTING_GLORY_ELO;

  cachedGloryEloStandings = {
    timestamp: now,
    totalGladiators: entries.length,
    averageElo,
    topElo: entries.length > 0 ? maxElo : STARTING_GLORY_ELO,
    entries,
  };

  return cachedGloryEloStandings;
}

// ============================================================================
// Interactive UI Forms
// ============================================================================

const MAX_MENU_ITERATIONS = 50;

/**
 * Opens paginated Slayer Leaderboard UI form.
 */
export async function openSlayerLeaderboardMenu(
  player: Player,
  records: readonly PlayerSlayerRecord[],
  page = 0,
  showProfile?: (accountId:string)=>Promise<void>
): Promise<void> {
  if (!player || !player.isValid) return;

  const sessionKey = `slayer_board_${player.id}`;
  if (!SessionManager.acquire(player, "slayer_leaderboard")) {
    player.sendMessage("§e[Slayer Board] You already have an open menu.");
    return;
  }

  try {
    let currentPage = Math.max(0, page);

    for (let iter = 0; iter < MAX_MENU_ITERATIONS; iter++) {
      if (!player.isValid) return;

      const data = getSlayerStandingsCached(records, true);
      const pageSize = 8;
      const totalPages = Math.max(1, Math.ceil(data.entries.length / pageSize));
      currentPage = Math.max(0, Math.min(currentPage, totalPages - 1));

      const pageEntries = data.entries.slice(
        currentPage * pageSize,
        (currentPage + 1) * pageSize
      );

      const header =
        `§6⚔ Grand Slayer Standings ⚔\n` +
        `§7Verified wilderness kills. The same opponent counts once every 30 minutes.\n` +
        `§7Total Slayers: §f${data.totalSlayers} §7| Total Kills: §c${data.totalWildernessKills} §7| Best Streak: §e${data.topBestStreak}\n` +
        `§7Page: §f${currentPage + 1} / ${totalPages}\n\n` +
        `§fSelect a slayer for standing breakdown:`;

      const res=await showMenu(player,{area:'SMP Slayer Standings',body:[header],pager:{page:currentPage,pages:totalPages},exit:'close',
        buttons:pageEntries.map(e=>({id:'account:'+e.accountId,label:e.rankDisplay+' '+e.displayName+(e.rank===1?' [Grand Champion]':''),detail:e.slayerKillsTotal+' Kills · Best: '+e.killStreakBest+' · Asc: '+e.totalAscensions,icon:'textures/items/iron_sword'}))});
      if(res.kind!=='selected'||res.id==='exit')return;
      if(res.id==='previous'){currentPage--;continue;}
      if(res.id==='next'){currentPage++;continue;}
      const selected=pageEntries.find(entry=>'account:'+entry.accountId===res.id);
      if (!selected) continue;
      if(showProfile){await showProfile(selected.accountId);continue;}

      const detailBody =
        `§6Slayer Standing Details\n\n` +
        `§7Fighter: §f${selected.displayName}\n` +
        `§7Authoritative Standing: §e${selected.rankDisplay}\n` +
        `§7Total Wilderness Kills: §c${selected.slayerKillsTotal}\n` +
        `§7Permanent Best Streak: §e${selected.killStreakBest}\n` +
        `§7Current Active Streak: §a${selected.currentStreak}\n` +
        `§7Gladiator Ascensions: §6${selected.totalAscensions}\n\n` +
        `§7The same opponent counts once every 30 minutes. Best streak is retained forever.`;

      const detail=await showMenu(player,{area:`Slayer: ${selected.displayName}`,body:[detailBody],exit:'close',buttons:[{id:'back',label:'Back to Standings',icon:'textures/ui/arrow_left'}]});
      if(detail.kind!=='selected'||detail.id!=='back')return;
    }
  } finally {
    SessionManager.release(player);
  }
}

function resolveGloryLeaderboardOptions(
  pageOrOptions: number | GloryLeaderboardOptions,
  legacyOrOptions?: ((accountId: string) => Promise<void>) | GloryLeaderboardOptions,
  optionsArg?: GloryLeaderboardOptions
): GloryLeaderboardOptions {
  const first = typeof pageOrOptions === "number" ? { page: pageOrOptions } : pageOrOptions;
  const second = typeof legacyOrOptions === "object" && legacyOrOptions !== null ? legacyOrOptions : {};
  return { ...first, ...second, ...(optionsArg ?? {}) };
}

function matchesGloryViewer(
  entry: GloryEloLeaderboardEntry,
  player: Player,
  opts: GloryLeaderboardOptions
): boolean {
  if (opts.viewerAccountId !== undefined) {
    return entry.accountId === opts.viewerAccountId;
  }
  if (opts.viewerName !== undefined) {
    return entry.displayName.toLowerCase() === sanitizePlayerDisplayName(opts.viewerName).toLowerCase();
  }
  if (entry.accountId === player.id) return true;
  if (!player.name) return false;
  return entry.displayName.toLowerCase() === sanitizePlayerDisplayName(player.name).toLowerCase();
}

/**
 * Opens paginated Glory Elo Leaderboard UI form.
 * Excludes zero-match accounts, emphasizes the viewer row, displays W/L/D and ties,
 * and opens a public Glory stats card on tap (legacy showProfile callback is retained for
 * signature compatibility and is never invoked so wealth profiles stay separate).
 */
export async function openGloryEloLeaderboardMenu(
  player: Player,
  records: readonly PlayerGloryEloRecord[],
  pageOrOptions: number | GloryLeaderboardOptions = 0,
  _legacyShowProfile?: ((accountId: string) => Promise<void>) | GloryLeaderboardOptions,
  optionsArg?: GloryLeaderboardOptions
): Promise<void> {
  if (!player || !player.isValid) return;

  const opts = resolveGloryLeaderboardOptions(pageOrOptions, _legacyShowProfile, optionsArg);
  if (opts.valid && !opts.valid()) return;

  if (!SessionManager.acquire(player, "glory_elo_leaderboard")) {
    player.sendMessage("§e[Glory Elo] You already have an open menu.");
    return;
  }

  const sessionToken = SessionManager.token(player);
  const current = () =>
    player.isValid &&
    SessionManager.isCurrent(player, sessionToken) &&
    (opts.valid ? opts.valid() : true);
  let goBack = false;

  try {
    let currentPage = Math.max(0, Math.floor(opts.page ?? 0));
    const exitMode = opts.exit ?? "close";

    for (let iter = 0; iter < MAX_MENU_ITERATIONS; iter++) {
      if (!current()) return;

      const data = getGloryEloStandingsCached(records, true);
      const pageSize = 8;
      const totalPages = Math.max(1, Math.ceil(data.entries.length / pageSize));
      currentPage = Math.max(0, Math.min(currentPage, totalPages - 1));

      const pageEntries = data.entries.slice(
        currentPage * pageSize,
        (currentPage + 1) * pageSize
      );

      const viewerEntry = data.entries.find((e) => matchesGloryViewer(e, player, opts));
      const viewerLine = viewerEntry
        ? `\n§eYour Standing: §f${viewerEntry.rankDisplay} §7· §6${viewerEntry.gloryElo} Elo §7· §a${viewerEntry.wins}W-${viewerEntry.losses}L-${viewerEntry.draws}D`
        : opts.viewerAccountId !== undefined
          ? `\n§7Your Standing: §eUnranked (0 ranked arena matches)`
          : "";

      const summaryLine =
        data.entries.length > 0
          ? `§7Total Gladiators: §f${data.totalGladiators} §7| Avg Elo: §e${data.averageElo} §7| Top Elo: §6${data.topElo}`
          : `§eNo ranked Colosseum matches have been completed yet.`;

      const header =
        `§6⚔ Colosseum Glory Elo Standings ⚔\n` +
        `§7Arena duels only (zero-match accounts excluded). Start: 1000, Floor: 500.\n` +
        summaryLine +
        viewerLine +
        `\n§7Page: §f${currentPage + 1} / ${totalPages}\n\n` +
        (data.entries.length > 0
          ? `§fSelect a gladiator for public Glory stats:`
          : `§7Play a ranked 1v1 or 2v2 match to enter the standings.`);

      const res = await showMenu(player, {
        area: "Glory Elo Standings",
        theme: "arena",
        body: [header],
        pager: { page: currentPage, pages: totalPages },
        exit: exitMode,
        buttons: pageEntries.map((e) => {
          const isViewer = matchesGloryViewer(e, player, opts);
          return {
            id: "account:" + e.accountId,
            label: `${isViewer ? "► " : ""}${e.rankDisplay} ${e.displayName}${isViewer ? " (You)" : ""}`,
            detail: `${e.gloryElo} Elo · ${e.wins}W-${e.losses}L-${e.draws}D · ${e.matchesPlayed}m`,
            icon: isViewer ? "textures/items/nether_star" : "textures/items/gold_sword",
          };
        }),
      });
      if (!current() || res.kind !== "selected") return;
      if (res.id === "exit") {
        if (exitMode === "back") goBack = true;
        return;
      }
      if (res.id === "previous") {
        currentPage--;
        continue;
      }
      if (res.id === "next") {
        currentPage++;
        continue;
      }
      const selected = pageEntries.find((entry) => "account:" + entry.accountId === res.id);
      if (!selected) continue;

      const isSelectedViewer = matchesGloryViewer(selected, player, opts);
      const winRate =
        selected.matchesPlayed > 0
          ? ((selected.wins / selected.matchesPlayed) * 100).toFixed(1) + "%"
          : "N/A";

      const detail = await showProfileCard(player, {
        area: "Glory Standings",
        screen: `${selected.displayName}${isSelectedViewer ? " (You)" : ""}`,
        theme: "arena",
        summary: {
          caption: `Standing ${selected.rankDisplay}${selected.isTied ? " (Tied)" : ""}`,
          headline: `${selected.gloryElo} Glory Elo`,
          note: "Colosseum ranked rating (start 1000 · floor 500)",
        },
        stats: [
          ["Gladiator", selected.displayName],
          ["Rank", `${selected.rankDisplay}${selected.isTied ? " (Tied)" : ""}`],
          ["Glory Elo", `${selected.gloryElo}`],
          ["Record (W-L-D)", `${selected.wins}W-${selected.losses}L-${selected.draws}D`],
          ["Matches played", `${selected.matchesPlayed}`],
          ["Win rate", winRate],
        ],
        bars: [],
        rows: [
          "Public Colosseum record only. Wilderness combat and wealth are excluded.",
        ],
      });
      if (!current() || detail.kind !== "selected" || detail.id !== "exit") return;
    }
  } finally {
    if (SessionManager.isCurrent(player, sessionToken)) {
      SessionManager.release(player);
    }
    if (goBack && player.isValid && (opts.valid ? opts.valid() : true) && opts.onBack) {
      await opts.onBack();
    }
  }
}
