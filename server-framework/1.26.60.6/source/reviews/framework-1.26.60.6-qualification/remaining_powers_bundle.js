// server-addons/economy/tools/bedrock/native_remaining_powers_probe.js
import { world as world9, system as system8, GameMode, ItemStack as ItemStack4, EquipmentSlot as EquipmentSlot4 } from "@minecraft/server";
import * as gameTest from "@minecraft/server-gametest";

// server-addons/economy/src/runtime/melee_evidence.ts
function qualifiedFallingCritical(state) {
  return state.onGround === false && state.falling === true && state.climbing === false && state.inWater === false && state.flying === false && state.gliding === false && typeof state.sprinting === "boolean" && state.blindness === false && state.riding === false && typeof state.velocityY === "number" && Number.isFinite(state.velocityY) && state.velocityY < 0;
}
var MeleeEvidence = class {
  samples = /* @__PURE__ */ new Map();
  capture(attacker, target, damage, tick, state) {
    if (!Number.isFinite(damage) || damage <= 0 || !Number.isSafeInteger(tick) || tick < 0) return;
    for (const [key2, rows2] of this.samples) {
      const current = rows2.filter((r) => tick >= r.tick && tick - r.tick <= 2);
      if (current.length) this.samples.set(key2, current);
      else this.samples.delete(key2);
    }
    const key = JSON.stringify([attacker, target]), rows = this.samples.get(key) ?? [];
    if (rows.length >= 8 || !this.samples.has(key) && this.samples.size >= 256) return;
    rows.push({ damage, tick, critical: qualifiedFallingCritical(state) });
    this.samples.set(key, rows);
  }
  consume(attacker, target, damage, tick) {
    const key = JSON.stringify([attacker, target]), rows = this.samples.get(key) ?? [], matches = rows.filter((row) => row.damage === damage && tick >= row.tick && tick - row.tick <= 2);
    if (!matches.length) return false;
    const selected = matches[0], ambiguous = matches.some((row) => row.critical !== selected.critical);
    this.samples.set(key, rows.filter((row) => ambiguous ? !matches.includes(row) : row !== selected));
    return !ambiguous && selected.critical;
  }
};

// server-addons/economy/src/core/colosseum_engine.ts
var GLORY_ELO_FLOOR = 500;
var GLORY_ELO_K_FACTOR = 32;
var MAX_MATCH_DURATION_MS = 3e5;
var GG_DURATION_MS = 6e3;
var VALID_MODES = Object.freeze(["1v1", "2v2"]);
var VALID_STAKE_TIERS = Object.freeze([5, 10, 25]);
var HOUSE_FEE_PERCENT = 10;
var ColosseumEngineError = class extends Error {
  code;
  constructor(code, message) {
    super(`[ColosseumEngine:${code}] ${message}`);
    this.name = "ColosseumEngineError";
    this.code = code;
  }
};
function deepFreeze(obj) {
  if (obj === null || typeof obj !== "object" || Object.isFrozen(obj)) {
    return obj;
  }
  Object.freeze(obj);
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (val !== null && typeof val === "object" && !Object.isFrozen(val)) {
      deepFreeze(val);
    }
  }
  return obj;
}
function isValidMode(mode) {
  return typeof mode === "string" && VALID_MODES.includes(mode);
}
function isValidStakeTier(tier) {
  return typeof tier === "number" && VALID_STAKE_TIERS.includes(tier);
}
function getWagerEconomics(mode, stakeTier) {
  if (!isValidMode(mode)) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", `Unsupported mode: ${String(mode)}`);
  }
  if (!isValidStakeTier(stakeTier)) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", `Unsupported stake tier: ${String(stakeTier)}`);
  }
  const totalPlayers = mode === "1v1" ? 2 : 4;
  const totalPot = stakeTier * totalPlayers;
  const houseFee = Math.floor(totalPot * HOUSE_FEE_PERCENT / 100);
  const netPurse = totalPot - houseFee;
  let normalPerWinnerPayout;
  let soloClutchPayout;
  if (mode === "1v1") {
    normalPerWinnerPayout = netPurse;
    soloClutchPayout = netPurse;
  } else {
    normalPerWinnerPayout = Math.floor(netPurse / 2);
    soloClutchPayout = netPurse;
  }
  return deepFreeze({
    mode,
    stakeTier,
    totalPlayers,
    totalPot,
    houseFee,
    netPurse,
    normalPerWinnerPayout,
    soloClutchPayout
  });
}
function calculateExpectedWinProbability(playerOrTeamRating, opponentOrTeamRating) {
  const diff = (opponentOrTeamRating - playerOrTeamRating) / 400;
  return 1 / (1 + Math.pow(10, diff));
}
function calculateDecisiveEloDelta(winnerRating, loserRating) {
  const ew = calculateExpectedWinProbability(winnerRating, loserRating);
  return Math.round(GLORY_ELO_K_FACTOR * (1 - ew));
}
function calculateTeamAverageRating(ratings) {
  if (ratings.length === 0) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", "Cannot calculate team average of empty ratings array");
  }
  const sum = ratings.reduce((acc, r) => acc + r, 0);
  return sum / ratings.length;
}
function startStaging(match, timestamp) {
  if (match.state !== "QUEUED") {
    throw new ColosseumEngineError(
      "INVALID_STATE_TRANSITION",
      `Cannot start staging from state '${match.state}'. Expected 'QUEUED'.`
    );
  }
  if (typeof timestamp !== "number" || !Number.isFinite(timestamp) || timestamp < match.createdAt) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", `Invalid staging timestamp: ${String(timestamp)}`);
  }
  return deepFreeze({
    ...match,
    state: "STAGING",
    stagingStartedAt: timestamp
  });
}
function startCombat(match, timestamp) {
  if (match.state !== "STAGING") {
    throw new ColosseumEngineError(
      "INVALID_STATE_TRANSITION",
      `Cannot start combat from state '${match.state}'. Expected 'STAGING'.`
    );
  }
  const minTime = match.stagingStartedAt ?? match.createdAt;
  if (typeof timestamp !== "number" || !Number.isFinite(timestamp) || timestamp < minTime) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", `Invalid combat timestamp: ${String(timestamp)}`);
  }
  return deepFreeze({
    ...match,
    state: "ACTIVE",
    combatStartedAt: timestamp
  });
}
function recordKnockout(match, playerId, timestamp) {
  if (match.state !== "ACTIVE") {
    throw new ColosseumEngineError(
      "INVALID_STATE_TRANSITION",
      `Cannot record knockout in state '${match.state}'. Expected 'ACTIVE'.`
    );
  }
  const pIndex = match.participants.findIndex((p) => p.playerId === playerId);
  if (pIndex === -1) {
    throw new ColosseumEngineError("PLAYER_NOT_FOUND", `Player ${playerId} is not in match ${match.matchId}`);
  }
  const target = match.participants[pIndex];
  if (target.isDisconnected) {
    throw new ColosseumEngineError("PLAYER_ALREADY_DISCONNECTED", `Player ${playerId} is already disconnected`);
  }
  if (target.isEliminated) {
    throw new ColosseumEngineError("PLAYER_ALREADY_ELIMINATED", `Player ${playerId} is already eliminated`);
  }
  const updatedParticipants = match.participants.map((p, idx) => {
    if (idx === pIndex) {
      return {
        ...p,
        isEliminated: true,
        eliminatedAt: timestamp
      };
    }
    return p;
  });
  return evaluateCombatOutcome(match, updatedParticipants, timestamp);
}
function recordSimultaneousKnockout(match, playerIds, timestamp) {
  if (match.state !== "ACTIVE") {
    throw new ColosseumEngineError(
      "INVALID_STATE_TRANSITION",
      `Cannot record simultaneous knockout in state '${match.state}'. Expected 'ACTIVE'.`
    );
  }
  if (!Array.isArray(playerIds) || playerIds.length === 0) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", "playerIds must be a non-empty array");
  }
  const targetSet = new Set(playerIds);
  for (const pid of targetSet) {
    const p = match.participants.find((part) => part.playerId === pid);
    if (!p) {
      throw new ColosseumEngineError("PLAYER_NOT_FOUND", `Player ${pid} is not in match ${match.matchId}`);
    }
    if (p.isDisconnected) {
      throw new ColosseumEngineError("PLAYER_ALREADY_DISCONNECTED", `Player ${pid} is already disconnected`);
    }
    if (p.isEliminated) {
      throw new ColosseumEngineError("PLAYER_ALREADY_ELIMINATED", `Player ${pid} is already eliminated`);
    }
  }
  const updatedParticipants = match.participants.map((p) => {
    if (targetSet.has(p.playerId)) {
      return {
        ...p,
        isEliminated: true,
        eliminatedAt: timestamp
      };
    }
    return p;
  });
  return evaluateCombatOutcome(match, updatedParticipants, timestamp);
}
function recordDisconnect(match, playerId, timestamp) {
  if (match.state !== "ACTIVE") {
    throw new ColosseumEngineError(
      "INVALID_STATE_TRANSITION",
      `Cannot record disconnect in state '${match.state}'. Expected 'ACTIVE'.`
    );
  }
  const pIndex = match.participants.findIndex((p) => p.playerId === playerId);
  if (pIndex === -1) {
    throw new ColosseumEngineError("PLAYER_NOT_FOUND", `Player ${playerId} is not in match ${match.matchId}`);
  }
  const target = match.participants[pIndex];
  if (target.isDisconnected) {
    throw new ColosseumEngineError("PLAYER_ALREADY_DISCONNECTED", `Player ${playerId} is already disconnected`);
  }
  const updatedParticipants = match.participants.map((p, idx) => {
    if (idx === pIndex) {
      return {
        ...p,
        isDisconnected: true,
        isEliminated: true,
        disconnectedAt: timestamp,
        eliminatedAt: p.eliminatedAt ?? timestamp
      };
    }
    return p;
  });
  return evaluateCombatOutcome(match, updatedParticipants, timestamp);
}
function evaluateCombatOutcome(match, updatedParticipants, timestamp) {
  const teamAActive = updatedParticipants.filter((p) => p.team === "team_a" && !p.isEliminated && !p.isDisconnected);
  const teamBActive = updatedParticipants.filter((p) => p.team === "team_b" && !p.isEliminated && !p.isDisconnected);
  if (teamAActive.length === 0 && teamBActive.length === 0) {
    return deepFreeze({
      ...match,
      participants: updatedParticipants,
      state: "GG",
      outcome: "DRAW",
      ggStartedAt: timestamp
    });
  }
  if (teamAActive.length === 0 && teamBActive.length > 0) {
    return deepFreeze({
      ...match,
      participants: updatedParticipants,
      state: "GG",
      outcome: "team_b",
      ggStartedAt: timestamp
    });
  }
  if (teamBActive.length === 0 && teamAActive.length > 0) {
    return deepFreeze({
      ...match,
      participants: updatedParticipants,
      state: "GG",
      outcome: "team_a",
      ggStartedAt: timestamp
    });
  }
  return deepFreeze({
    ...match,
    participants: updatedParticipants
  });
}
function checkTimeout(match, currentTimestamp) {
  if (match.state !== "ACTIVE") {
    throw new ColosseumEngineError(
      "INVALID_STATE_TRANSITION",
      `Cannot check timeout in state '${match.state}'. Expected 'ACTIVE'.`
    );
  }
  if (typeof currentTimestamp !== "number" || !Number.isFinite(currentTimestamp)) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", `Invalid timestamp: ${String(currentTimestamp)}`);
  }
  const combatStart = match.combatStartedAt ?? match.stagingStartedAt ?? match.createdAt;
  const elapsed = currentTimestamp - combatStart;
  if (elapsed >= MAX_MATCH_DURATION_MS) {
    return deepFreeze({
      ...match,
      state: "GG",
      outcome: "DRAW",
      ggStartedAt: currentTimestamp
    });
  }
  return match;
}
function settleMatch(match, timestamp, options) {
  if (match.state !== "GG") {
    throw new ColosseumEngineError(
      "INVALID_STATE_TRANSITION",
      `Cannot settle match in state '${match.state}'. Expected 'GG'.`
    );
  }
  if (!match.outcome) {
    throw new ColosseumEngineError("INVALID_STATE_TRANSITION", "Cannot settle match with undefined outcome");
  }
  const ggStart = match.ggStartedAt ?? match.combatStartedAt ?? match.createdAt;
  const ggElapsed = timestamp - ggStart;
  if (!options?.allowEarlySettlement && ggElapsed < GG_DURATION_MS) {
    throw new ColosseumEngineError(
      "GG_WINDOW_NOT_EXPIRED",
      `GG handshake window requires ${GG_DURATION_MS}ms, elapsed: ${ggElapsed}ms`
    );
  }
  const settlement = computeSettlement(match, timestamp);
  return deepFreeze({
    ...match,
    state: "SETTLED",
    settledAt: timestamp,
    settlement
  });
}
function cancelMatch(match, reason, timestamp) {
  if (match.state !== "QUEUED" && match.state !== "STAGING") {
    throw new ColosseumEngineError(
      "INVALID_STATE_TRANSITION",
      `Cannot cancel match in state '${match.state}'. Allowed only in 'QUEUED' or 'STAGING'.`
    );
  }
  if (!reason || typeof reason !== "string" || reason.trim() === "") {
    throw new ColosseumEngineError("INVALID_ARGUMENT", "Cancellation reason must be a non-empty string");
  }
  const settlement = computeCancellationSettlement(match, timestamp);
  return deepFreeze({
    ...match,
    state: "CANCELLED",
    cancelledAt: timestamp,
    cancelReason: reason.trim(),
    outcome: "DRAW",
    settlement
  });
}
function computeSettlement(match, settledAt) {
  const economics = getWagerEconomics(match.mode, match.stakeTier);
  const outcome = match.outcome;
  if (outcome === "DRAW") {
    const playerSettlements2 = match.participants.map((p) => ({
      playerId: p.playerId,
      team: p.team,
      initialStake: match.stakeTier,
      payout: 0,
      refund: match.stakeTier,
      netCoinChange: 0,
      initialRating: p.initialRating,
      newRating: p.initialRating,
      ratingDelta: 0,
      isDisconnected: p.isDisconnected,
      isEliminated: p.isEliminated
    }));
    const totalRefunds2 = economics.totalPot;
    return deepFreeze({
      matchId: match.matchId,
      mode: match.mode,
      stakeTier: match.stakeTier,
      outcome: "DRAW",
      totalPot: economics.totalPot,
      houseFee: 0,
      totalPayouts: 0,
      totalRefunds: totalRefunds2,
      playerSettlements: playerSettlements2,
      settledAt
    });
  }
  const winningTeam = outcome;
  const losingTeam = winningTeam === "team_a" ? "team_b" : "team_a";
  const winningParticipants = match.participants.filter((p) => p.team === winningTeam);
  const losingParticipants = match.participants.filter((p) => p.team === losingTeam);
  let eloDelta = 0;
  if (match.mode === "1v1") {
    const winner = winningParticipants[0];
    const loser = losingParticipants[0];
    eloDelta = calculateDecisiveEloDelta(winner.initialRating, loser.initialRating);
  } else {
    const winningTeamRating = calculateTeamAverageRating(winningParticipants.map((p) => p.initialRating));
    const losingTeamRating = calculateTeamAverageRating(losingParticipants.map((p) => p.initialRating));
    eloDelta = calculateDecisiveEloDelta(winningTeamRating, losingTeamRating);
  }
  const connectedWinners = winningParticipants.filter((p) => !p.isDisconnected);
  const isSoloClutch = match.mode === "2v2" && connectedWinners.length === 1;
  const playerSettlements = match.participants.map((p) => {
    const isWinner = p.team === winningTeam;
    let payout = 0;
    let ratingDelta = 0;
    let newRating = p.initialRating;
    if (isWinner) {
      if (p.isDisconnected) {
        payout = 0;
        ratingDelta = 0;
        newRating = p.initialRating;
      } else if (isSoloClutch) {
        payout = economics.soloClutchPayout;
        ratingDelta = eloDelta;
        newRating = p.initialRating + eloDelta;
      } else {
        payout = economics.normalPerWinnerPayout;
        ratingDelta = eloDelta;
        newRating = p.initialRating + eloDelta;
      }
    } else {
      payout = 0;
      newRating = Math.max(GLORY_ELO_FLOOR, p.initialRating - eloDelta);
      ratingDelta = newRating - p.initialRating;
    }
    const netCoinChange = payout - match.stakeTier;
    return {
      playerId: p.playerId,
      team: p.team,
      initialStake: match.stakeTier,
      payout,
      refund: 0,
      netCoinChange,
      initialRating: p.initialRating,
      newRating,
      ratingDelta,
      isDisconnected: p.isDisconnected,
      isEliminated: p.isEliminated
    };
  });
  const totalPayouts = playerSettlements.reduce((sum, ps) => sum + ps.payout, 0);
  const totalRefunds = 0;
  const houseFee = economics.houseFee;
  if (economics.totalPot !== houseFee + totalPayouts + totalRefunds) {
    throw new ColosseumEngineError(
      "CONSERVATION_VIOLATION",
      `Pot invariant broken: totalPot(${economics.totalPot}) !== houseFee(${houseFee}) + payouts(${totalPayouts}) + refunds(${totalRefunds})`
    );
  }
  return deepFreeze({
    matchId: match.matchId,
    mode: match.mode,
    stakeTier: match.stakeTier,
    outcome,
    totalPot: economics.totalPot,
    houseFee,
    totalPayouts,
    totalRefunds,
    playerSettlements,
    settledAt
  });
}
function computeCancellationSettlement(match, settledAt) {
  const economics = getWagerEconomics(match.mode, match.stakeTier);
  const playerSettlements = match.participants.map((p) => ({
    playerId: p.playerId,
    team: p.team,
    initialStake: match.stakeTier,
    payout: 0,
    refund: match.stakeTier,
    netCoinChange: 0,
    initialRating: p.initialRating,
    newRating: p.initialRating,
    ratingDelta: 0,
    isDisconnected: p.isDisconnected,
    isEliminated: p.isEliminated
  }));
  return deepFreeze({
    matchId: match.matchId,
    mode: match.mode,
    stakeTier: match.stakeTier,
    outcome: "DRAW",
    totalPot: economics.totalPot,
    houseFee: 0,
    totalPayouts: 0,
    totalRefunds: economics.totalPot,
    playerSettlements,
    settledAt
  });
}
function getParticipant(match, playerId) {
  return match.participants.find((p) => p.playerId === playerId);
}
function isMatchTimedOut(match, currentTimestamp) {
  if (match.state !== "ACTIVE") return false;
  const start = match.combatStartedAt ?? match.stagingStartedAt ?? match.createdAt;
  return currentTimestamp - start >= MAX_MATCH_DURATION_MS;
}

// server-addons/economy/src/core/streak_powers.ts
var STREAK_TIER_WIND_TRAIL_MIN = 3;
var STREAK_TIER_RAMPAGE_MIN = 5;
var STREAK_TIER_THUNDERCLAP_MIN = 7;
var TIER_3_KILL_SPEED_LEVEL = 1;
var TIER_3_KILL_SPEED_DURATION_SECONDS = 5;
var TIER_5_PASSIVE_SPEED_LEVEL = 1;
var TIER_5_FLAME_STRIKES_DURATION_SECONDS = 2.5;
var TIER_5_KILL_ABSORPTION_HEARTS = 2;
var TIER_5_KILL_ABSORPTION_HP = 4;
var TIER_5_KILL_ABSORPTION_DURATION_SECONDS = 30;
var TIER_7_THUNDERCLAP_SLOWNESS_LEVEL = 1;
var TIER_7_THUNDERCLAP_SLOWNESS_DURATION_SECONDS = 1.5;
var PHOENIX_HP_RESTORED = 8;
var PHOENIX_SPEED_LEVEL = 2;
var PHOENIX_SPEED_DURATION_SECONDS = 4;
var PHOENIX_KNOCKBACK_BLOCKS = 5;
var PHOENIX_SOUND_CUE = "TEMPLE_GONG";
var HUNTER_RADAR_INTERVAL_NORMAL_SECONDS = 30;
var HUNTER_RADAR_INTERVAL_OVERDRIVE_SECONDS = 5;
var PHOENIX_ANNOUNCEMENT_TEMPLATE = "\xA76[PHOENIX] Phoenix Defiance activated! Fatal blow intercepted for {player}.";
var StreakPowersError = class extends Error {
  code;
  constructor(code, message) {
    super(`[StreakPowers:${code}] ${message}`);
    this.name = "StreakPowersError";
    this.code = code;
  }
};
function formatPhoenixAnnouncement(playerName) {
  const safeName = playerName.trim() || "Unknown Fighter";
  return PHOENIX_ANNOUNCEMENT_TEMPLATE.replace("{player}", safeName);
}
function createInitialStreakState(accountId, displayName = "") {
  if (!accountId || typeof accountId !== "string" || accountId.trim().length === 0) {
    throw new StreakPowersError("INVALID_ACCOUNT_ID", "accountId must be a non-empty string");
  }
  return Object.freeze({
    accountId: accountId.trim(),
    displayName: typeof displayName === "string" ? displayName.trim() : "",
    currentStreak: 0,
    killStreakBest: 0,
    slayerKillsTotal: 0,
    phoenixAvailable: false,
    phoenixConsumedThisStreak: false,
    totalAscensions: 0
  });
}
function evaluateEffectivePowers(streak, inArena, phoenixConsumed = false) {
  const safeStreak = typeof streak === "number" && Number.isSafeInteger(streak) ? Math.max(0, streak) : 0;
  if (inArena) {
    return Object.freeze({
      streak: safeStreak,
      inArena: true,
      speedBuffLevel: 0,
      hasNightVision: false,
      flameStrikesEnabled: false,
      flameStrikesDurationSeconds: 0,
      thunderclapCritsEnabled: false,
      thunderclapSlownessLevel: 0,
      thunderclapSlownessDurationSeconds: 0,
      onKillSpeedLevel: 0,
      onKillSpeedDurationSeconds: 0,
      onKillHungerRefill: false,
      onKillSaturationRefill: false,
      onKillAbsorptionHearts: 0,
      onKillAbsorptionHp: 0,
      onKillAbsorptionDurationSeconds: 0,
      phoenixDefianceEligible: false,
      hunterRadarIntervalSeconds: HUNTER_RADAR_INTERVAL_NORMAL_SECONDS,
      whiteWindTrail: false,
      fieryAura: false,
      civicBountyQualified: false
    });
  }
  const tier3Plus = safeStreak >= STREAK_TIER_WIND_TRAIL_MIN;
  const tier5Plus = safeStreak >= STREAK_TIER_RAMPAGE_MIN;
  const tier7Plus = safeStreak >= STREAK_TIER_THUNDERCLAP_MIN;
  return Object.freeze({
    streak: safeStreak,
    inArena: false,
    // Active buffs while streak maintained
    speedBuffLevel: tier5Plus ? TIER_5_PASSIVE_SPEED_LEVEL : 0,
    hasNightVision: tier5Plus,
    // Passive combat powers
    flameStrikesEnabled: tier5Plus,
    flameStrikesDurationSeconds: tier5Plus ? TIER_5_FLAME_STRIKES_DURATION_SECONDS : 0,
    thunderclapCritsEnabled: tier7Plus,
    thunderclapSlownessLevel: tier7Plus ? TIER_7_THUNDERCLAP_SLOWNESS_LEVEL : 0,
    thunderclapSlownessDurationSeconds: tier7Plus ? TIER_7_THUNDERCLAP_SLOWNESS_DURATION_SECONDS : 0,
    // On-kill powers
    // At streak 3-4, kill grants 5s Speed I. At streak 5+, permanent Speed I is already active.
    onKillSpeedLevel: tier3Plus && !tier5Plus ? TIER_3_KILL_SPEED_LEVEL : 0,
    onKillSpeedDurationSeconds: tier3Plus && !tier5Plus ? TIER_3_KILL_SPEED_DURATION_SECONDS : 0,
    onKillHungerRefill: tier3Plus,
    onKillSaturationRefill: tier3Plus,
    onKillAbsorptionHearts: tier5Plus ? TIER_5_KILL_ABSORPTION_HEARTS : 0,
    onKillAbsorptionHp: tier5Plus ? TIER_5_KILL_ABSORPTION_HP : 0,
    onKillAbsorptionDurationSeconds: tier5Plus ? TIER_5_KILL_ABSORPTION_DURATION_SECONDS : 0,
    // Lifeline: eligible if streak >= 7 and not yet consumed
    phoenixDefianceEligible: tier7Plus && !phoenixConsumed,
    // Hunter Radar Overdrive: accelerates from 30s to 5s at streak 7+
    hunterRadarIntervalSeconds: tier7Plus ? HUNTER_RADAR_INTERVAL_OVERDRIVE_SECONDS : HUNTER_RADAR_INTERVAL_NORMAL_SECONDS,
    // Cosmetics & Civics
    whiteWindTrail: tier3Plus,
    fieryAura: tier5Plus,
    civicBountyQualified: tier5Plus
  });
}
function evaluateMeleeHit(streak, inArena, isJumpCrit) {
  if (inArena) {
    return Object.freeze({
      inArena: true,
      igniteEnemies: false,
      igniteDurationSeconds: 0,
      inflictSlowness: false,
      slownessLevel: 0,
      slownessDurationSeconds: 0
    });
  }
  const safeStreak = typeof streak === "number" && Number.isSafeInteger(streak) ? Math.max(0, streak) : 0;
  const flameStrikes = safeStreak >= STREAK_TIER_RAMPAGE_MIN;
  const thunderclap = safeStreak >= STREAK_TIER_THUNDERCLAP_MIN && Boolean(isJumpCrit);
  return Object.freeze({
    inArena: false,
    igniteEnemies: flameStrikes,
    igniteDurationSeconds: flameStrikes ? TIER_5_FLAME_STRIKES_DURATION_SECONDS : 0,
    inflictSlowness: thunderclap,
    slownessLevel: thunderclap ? TIER_7_THUNDERCLAP_SLOWNESS_LEVEL : 0,
    slownessDurationSeconds: thunderclap ? TIER_7_THUNDERCLAP_SLOWNESS_DURATION_SECONDS : 0
  });
}
function canTriggerPhoenix(state, inArena) {
  if (inArena) return false;
  return state.currentStreak >= STREAK_TIER_THUNDERCLAP_MIN && state.phoenixAvailable && !state.phoenixConsumedThisStreak;
}
function processPhoenixLifeline(state, inArena) {
  if (inArena) {
    return Object.freeze({
      triggered: false,
      reason: "SUPPRESSED_IN_ARENA",
      updatedState: state
    });
  }
  if (state.currentStreak < STREAK_TIER_THUNDERCLAP_MIN) {
    return Object.freeze({
      triggered: false,
      reason: "INSUFFICIENT_STREAK",
      updatedState: state
    });
  }
  if (state.phoenixConsumedThisStreak || !state.phoenixAvailable) {
    return Object.freeze({
      triggered: false,
      reason: "ALREADY_CONSUMED_THIS_STREAK",
      updatedState: state
    });
  }
  const updatedState = Object.freeze({
    accountId: state.accountId,
    displayName: state.displayName,
    currentStreak: state.currentStreak,
    killStreakBest: state.killStreakBest,
    slayerKillsTotal: state.slayerKillsTotal,
    phoenixAvailable: false,
    phoenixConsumedThisStreak: true,
    totalAscensions: state.totalAscensions,
    ...state.lastAscensionTimestamp !== void 0 ? { lastAscensionTimestamp: state.lastAscensionTimestamp } : {}
  });
  return Object.freeze({
    triggered: true,
    updatedState,
    effects: Object.freeze({
      damageIntercepted: true,
      hpRestored: PHOENIX_HP_RESTORED,
      speedLevel: PHOENIX_SPEED_LEVEL,
      speedDurationSeconds: PHOENIX_SPEED_DURATION_SECONDS,
      knockbackPushBlocks: PHOENIX_KNOCKBACK_BLOCKS,
      soundCue: PHOENIX_SOUND_CUE,
      announcement: formatPhoenixAnnouncement(state.displayName || state.accountId)
    })
  });
}
function processStreakReset(state, cause) {
  const previousStreak = state.currentStreak;
  const newBest = Math.max(state.killStreakBest, previousStreak);
  const newState = Object.freeze({
    accountId: state.accountId,
    displayName: state.displayName,
    currentStreak: 0,
    killStreakBest: newBest,
    slayerKillsTotal: state.slayerKillsTotal,
    phoenixAvailable: false,
    phoenixConsumedThisStreak: false,
    totalAscensions: state.totalAscensions,
    ...state.lastAscensionTimestamp !== void 0 ? { lastAscensionTimestamp: state.lastAscensionTimestamp } : {}
  });
  const effectivePowers = evaluateEffectivePowers(0, false, false);
  return Object.freeze({
    resetOccurred: previousStreak > 0,
    cause,
    previousStreak,
    newState,
    effectivePowers
  });
}

// server-addons/economy/src/runtime/combat_runtime.ts
var DEFAULT_COMBAT_ZONE_CONFIG = Object.freeze({
  dimension: "minecraft:overworld",
  plazaSafeBounds: Object.freeze({
    min: Object.freeze({ x: 50, y: 50, z: 150 }),
    max: Object.freeze({ x: 150, y: 120, z: 250 })
  }),
  arenaBounds: Object.freeze({
    min: Object.freeze({ x: 160, y: 50, z: 150 }),
    max: Object.freeze({ x: 220, y: 120, z: 250 })
  }),
  safePlazaSpawn: Object.freeze({ x: 100, y: 71, z: 200 }),
  arenaSpectatorSpawn: Object.freeze({ x: 100, y: 71, z: 200 }),
  combatTagDurationMs: 1e4,
  ggDurationMs: GG_DURATION_MS,
  // 6000 ms
  maxMatchDurationMs: MAX_MATCH_DURATION_MS
  // 300000 ms (5 min)
});
function isValidArmorSnapshot(snapshot, playerId) {
  if (!snapshot || typeof snapshot !== "object") return false;
  const s = snapshot;
  if (s.playerId !== playerId || !Number.isSafeInteger(s.timestamp) || s.timestamp < 0 || !Array.isArray(s.pieces) || s.pieces.length > 6) return false;
  const slots = /* @__PURE__ */ new Set();
  return s.pieces.every((piece) => {
    if (!piece || !Number.isSafeInteger(piece.slot) || piece.slot < 0 || piece.slot > 5 || slots.has(piece.slot) || typeof piece.typeId !== "string" || !piece.typeId || piece.typeId.length > 256 || !Number.isSafeInteger(piece.damage) || piece.damage < 0) return false;
    slots.add(piece.slot);
    return true;
  });
}
var CombatRuntimeError = class extends Error {
  constructor(code, message) {
    super(`[CombatRuntime:${code}] ${message}`);
    this.code = code;
    this.name = "CombatRuntimeError";
  }
};
function isInsideBoundingBox(pos, box) {
  return pos.x >= box.min.x && pos.x <= box.max.x && pos.y >= box.min.y && pos.y <= box.max.y && pos.z >= box.min.z && pos.z <= box.max.z;
}
function projectedHealthAfterHit(event, currentHealth) {
  if (!Number.isFinite(event.damage) || event.damage < 0 || !Number.isFinite(currentHealth)) throw new CombatRuntimeError("INVALID_HEALTH_OBSERVATION", "Invalid damage/health observation");
  if (event.healthPhase === "POST_DAMAGE") {
    if (event.absorptionUnresolved === true) throw new CombatRuntimeError("ABSORPTION_UNQUALIFIED", "Native absorption must be resolved before damage classification");
    if (!Number.isFinite(event.observedHealthAfterDamage)) throw new CombatRuntimeError("INVALID_HEALTH_OBSERVATION", "Native post-damage health is unavailable");
    return Math.max(0, event.observedHealthAfterDamage);
  }
  if (event.healthPhase !== void 0 && event.healthPhase !== "PRE_DAMAGE") throw new CombatRuntimeError("INVALID_HEALTH_OBSERVATION", "Unknown hurt callback health phase");
  return Math.max(0, currentHealth - event.damage);
}
function classifyCombatZone(location, dimension, config = DEFAULT_COMBAT_ZONE_CONFIG) {
  const bank = config.getCommissionedBank ? config.getCommissionedBank() : config.bankBounds ? { dimension: config.dimension, bounds: config.bankBounds } : void 0;
  if (bank && dimension === bank.dimension && isInsideBoundingBox(location, bank.bounds)) return "PLAZA_SAFE";
  if (dimension !== config.dimension) {
    return "WILDERNESS";
  }
  if (config.arenaPublicBounds && isInsideBoundingBox(location, config.arenaPublicBounds)) return "ARENA";
  if (isInsideBoundingBox(location, config.plazaSafeBounds)) {
    return "PLAZA_SAFE";
  }
  if (isInsideBoundingBox(location, config.arenaBounds) && (!config.arenaFloorSections || config.arenaFloorSections.some((section) => isInsideBoundingBox(location, section)))) {
    return "ARENA";
  }
  return "WILDERNESS";
}
function deepClone(obj) {
  if (obj === null || typeof obj !== "object") {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(deepClone);
  }
  const copy = {};
  for (const [k, v] of Object.entries(obj)) {
    copy[k] = deepClone(v);
  }
  return copy;
}
function deepFreeze2(obj) {
  if (obj === null || typeof obj !== "object") {
    return obj;
  }
  Object.freeze(obj);
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (val !== null && typeof val === "object" && !Object.isFrozen(val)) {
      deepFreeze2(val);
    }
  }
  return obj;
}
var CombatRuntime = class {
  config;
  env;
  // Arena matches state
  matches = /* @__PURE__ */ new Map();
  pendingArenaDeaths = /* @__PURE__ */ new Map();
  unacknowledgedArenaResults = /* @__PURE__ */ new Map();
  playerToMatchId = /* @__PURE__ */ new Map();
  eliminatedFighters = /* @__PURE__ */ new Set();
  durabilitySnapshots = /* @__PURE__ */ new Map();
  unavailableArenaPositions = /* @__PURE__ */ new Map();
  pendingPlazaRestorations = /* @__PURE__ */ new Map();
  combatLogEvidences = /* @__PURE__ */ new Map();
  // Player health tracking (internal simulation/cache only - never invokes native env synchronously)
  playerHealthMap = /* @__PURE__ */ new Map();
  // Deferred mutations queue for restricted Script API execution contexts
  deferredMutations = [];
  // Recent knockouts tracking for shared tick resolution boundary (mutual KO / DRAW), keyed by matchId
  recentKnockoutsByMatch = /* @__PURE__ */ new Map();
  // Match transition to GG tick tracking
  matchGGTransitionTick = /* @__PURE__ */ new Map();
  // Wilderness combat tags
  combatTags = /* @__PURE__ */ new Map();
  // Wilderness player streak state store
  streakStates = /* @__PURE__ */ new Map();
  // Bidirectional identity mappings (native entity ID <-> authoritative account ID)
  entityToAccount = /* @__PURE__ */ new Map();
  accountToEntity = /* @__PURE__ */ new Map();
  constructor(config, env) {
    this.config = Object.freeze({
      dimension: config?.dimension ?? DEFAULT_COMBAT_ZONE_CONFIG.dimension,
      plazaSafeBounds: config?.plazaSafeBounds ?? DEFAULT_COMBAT_ZONE_CONFIG.plazaSafeBounds,
      arenaBounds: config?.arenaBounds ?? DEFAULT_COMBAT_ZONE_CONFIG.arenaBounds,
      arenaPublicBounds: config?.arenaPublicBounds,
      arenaFloorSections: config?.arenaFloorSections,
      arenaTeamSpawns: config?.arenaTeamSpawns,
      safePlazaSpawn: config?.safePlazaSpawn ?? DEFAULT_COMBAT_ZONE_CONFIG.safePlazaSpawn,
      arenaSpectatorSpawn: config?.arenaSpectatorSpawn ?? DEFAULT_COMBAT_ZONE_CONFIG.arenaSpectatorSpawn,
      combatTagDurationMs: config?.combatTagDurationMs ?? DEFAULT_COMBAT_ZONE_CONFIG.combatTagDurationMs,
      ggDurationMs: config?.ggDurationMs ?? DEFAULT_COMBAT_ZONE_CONFIG.ggDurationMs,
      maxMatchDurationMs: config?.maxMatchDurationMs ?? DEFAULT_COMBAT_ZONE_CONFIG.maxMatchDurationMs,
      allowEquipmentWear: config?.allowEquipmentWear,
      arenaNativeDeaths: config?.arenaNativeDeaths,
      isBountyCombatAllowed: config?.isBountyCombatAllowed,
      resolveAccountId: config?.resolveAccountId,
      resolveEntityId: config?.resolveEntityId,
      bankBounds: config?.bankBounds,
      getCommissionedBank: config?.getCommissionedBank
    });
    this.env = env;
  }
  getEnvironmentPort() {
    return this.env;
  }
  // --------------------------------------------------------------------------
  // Deferred Combat Mutations Queue
  // --------------------------------------------------------------------------
  enqueueDeferredMutation(mutation) {
    if (this.config.allowEquipmentWear && mutation.type === "RESTORE_ARMOR_DURABILITY") return;
    const targetEntity = mutation.targetId ? this.resolveEntityId(mutation.targetId) : void 0;
    const sessionToken = mutation.targetId ? this.env?.getSessionIdentity?.(mutation.targetId) ?? (targetEntity ? this.env?.getSessionIdentity?.(targetEntity) : void 0) : void 0;
    this.deferredMutations.push({
      ...mutation,
      sessionIdentity: sessionToken,
      armorSnapshot: mutation.type === "RESTORE_ARMOR_DURABILITY" && mutation.targetId ? deepClone(this.durabilitySnapshots.get(mutation.targetId)) : void 0
    });
  }
  drainDeferredMutations() {
    return this.deferredMutations.splice(0, this.deferredMutations.length);
  }
  getDeferredQueueLength() {
    return this.deferredMutations.length;
  }
  processDeferredMutations() {
    let processedCount = 0;
    while (this.deferredMutations.length > 0) {
      const m = this.deferredMutations[0];
      try {
        this.executeDeferredMutation(m);
        this.deferredMutations.shift();
        processedCount++;
      } catch (err) {
        throw err;
      }
    }
    return processedCount;
  }
  executeDeferredMutation(m) {
    const target = m.targetId ? this.resolveEntityId(m.targetId) ?? m.targetId : void 0;
    if (m.targetId && this.env?.getSessionIdentity) {
      const current = (target ? this.env.getSessionIdentity(target) : void 0) ?? this.env.getSessionIdentity(m.targetId);
      if (!current || current !== m.sessionIdentity) {
        throw new CombatRuntimeError("STALE_SESSION", `Deferred effect belongs to another incarnation of ${m.targetId}`);
      }
    }
    switch (m.type) {
      case "RESTORE_HEALTH_SATURATION":
        if (target) {
          if (this.env?.restoreHealthAndSaturation) {
            this.env.restoreHealthAndSaturation(target, m.hp, m.saturation);
          } else if (this.env?.setPlayerHealth && m.hp !== void 0) {
            this.env.setPlayerHealth(target, m.hp);
          }
        }
        break;
      case "RESTORE_ARMOR_DURABILITY":
        if (target) {
          if (!m.armorSnapshot || !this.env?.setArmorDurability) {
            throw new CombatRuntimeError("CUSTODY_RESTORATION_UNAVAILABLE", "Verified equipment preimage/writeback missing");
          }
          this.env.setArmorDurability(target, m.armorSnapshot);
        }
        break;
      case "TELEPORT":
        if (target && m.location) {
          this.env?.teleportPlayer(target, m.location, m.dimension);
        }
        break;
      case "APPLY_EFFECT":
        if (target && m.effectName) {
          this.env?.applyEffect(
            target,
            m.effectName,
            m.durationTicks ?? 20,
            m.amplifier ?? 0
          );
        }
        break;
      case "REMOVE_EFFECT":
        if (target && m.effectName) {
          this.env?.removeEffect(target, m.effectName);
        }
        break;
      case "PLAY_SOUND":
        if (target && m.soundName) {
          this.env?.playSound(target, m.soundName);
        }
        break;
      case "APPLY_KNOCKBACK":
        if (target && m.location) {
          this.env?.applyKnockback(
            target,
            m.location,
            m.knockbackStrength ?? 5
          );
        }
        break;
      case "BROADCAST_MESSAGE":
        if (m.message) {
          this.env?.broadcastMessage(m.message);
        }
        break;
      case "SEND_MESSAGE":
        if (target && m.message) {
          this.env?.sendMessage(target, m.message);
        }
        break;
    }
  }
  // --------------------------------------------------------------------------
  // Static & Instance Recovery Persistence
  // --------------------------------------------------------------------------
  static clearGlobalRecoveryState() {
  }
  exportRecoveryState() {
    return deepFreeze2(JSON.parse(JSON.stringify({
      version: 2,
      plazaRestorations: Array.from(this.pendingPlazaRestorations.values()).map((e) => deepClone(e)),
      combatLogEvidences: Array.from(this.combatLogEvidences.values()).map((e) => deepClone(e))
    })));
  }
  getPendingPlazaRestoration(playerId) {
    const existing = this.pendingPlazaRestorations.get(playerId);
    return existing ? deepClone(existing) : void 0;
  }
  acknowledgePlazaRestoration(playerId, restorationId, sessionIdentity) {
    const existing = this.pendingPlazaRestorations.get(playerId);
    if (!existing || existing.restorationId !== restorationId) {
      return false;
    }
    if (existing.sessionIdentity !== sessionIdentity) {
      return false;
    }
    this.pendingPlazaRestorations.delete(playerId);
    return true;
  }
  validateStreakResetResult(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "streakReset must be a non-null object");
    }
    const obj = raw;
    const allowedKeys = /* @__PURE__ */ new Set(["resetOccurred", "cause", "previousStreak", "newState", "effectivePowers"]);
    for (const k of Object.keys(obj)) {
      if (!allowedKeys.has(k)) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Unsupported key in streakReset: ${k}`);
      }
    }
    if (typeof obj.resetOccurred !== "boolean") {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "streakReset.resetOccurred must be a boolean");
    }
    const validCauses = /* @__PURE__ */ new Set(["WILDERNESS_PVP_DEATH", "WILDERNESS_PVE_DEATH", "TAGGED_DISCONNECT_EXECUTION"]);
    if (typeof obj.cause !== "string" || !validCauses.has(obj.cause)) {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Invalid streakReset.cause: ${String(obj.cause)}`);
    }
    if (typeof obj.previousStreak !== "number" || !Number.isSafeInteger(obj.previousStreak) || obj.previousStreak < 0) {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "streakReset.previousStreak must be a safe non-negative integer");
    }
    if (!obj.newState || typeof obj.newState !== "object" || Array.isArray(obj.newState)) {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "streakReset.newState must be an object");
    }
    const state = obj.newState;
    const allowedStateKeys = /* @__PURE__ */ new Set([
      "accountId",
      "displayName",
      "currentStreak",
      "killStreakBest",
      "slayerKillsTotal",
      "phoenixAvailable",
      "phoenixConsumedThisStreak",
      "totalAscensions",
      "lastAscensionTimestamp"
    ]);
    for (const k of Object.keys(state)) {
      if (!allowedStateKeys.has(k)) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Unsupported key in streakReset.newState: ${k}`);
      }
    }
    if (typeof state.accountId !== "string" || state.accountId.trim() === "") {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "newState.accountId must be a non-empty string");
    }
    if (typeof state.displayName !== "string") {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "newState.displayName must be a string");
    }
    for (const numKey of ["currentStreak", "killStreakBest", "slayerKillsTotal", "totalAscensions"]) {
      const v = state[numKey];
      if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `newState.${numKey} must be a safe non-negative integer`);
      }
    }
    if (typeof state.phoenixAvailable !== "boolean" || typeof state.phoenixConsumedThisStreak !== "boolean") {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "newState phoenix flags must be booleans");
    }
    if (state.lastAscensionTimestamp !== void 0) {
      if (typeof state.lastAscensionTimestamp !== "number" || !Number.isSafeInteger(state.lastAscensionTimestamp) || state.lastAscensionTimestamp < 0) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "newState.lastAscensionTimestamp must be a safe non-negative integer");
      }
    }
    if (!obj.effectivePowers || typeof obj.effectivePowers !== "object" || Array.isArray(obj.effectivePowers)) {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "streakReset.effectivePowers must be an object");
    }
    const powers = obj.effectivePowers;
    const allowedPowerKeys = /* @__PURE__ */ new Set([
      "streak",
      "inArena",
      "speedBuffLevel",
      "hasNightVision",
      "flameStrikesEnabled",
      "flameStrikesDurationSeconds",
      "thunderclapCritsEnabled",
      "thunderclapSlownessLevel",
      "thunderclapSlownessDurationSeconds",
      "onKillSpeedLevel",
      "onKillSpeedDurationSeconds",
      "onKillHungerRefill",
      "onKillSaturationRefill",
      "onKillAbsorptionHearts",
      "onKillAbsorptionHp",
      "onKillAbsorptionDurationSeconds",
      "phoenixDefianceEligible",
      "hunterRadarIntervalSeconds",
      "whiteWindTrail",
      "fieryAura",
      "civicBountyQualified"
    ]);
    for (const k of Object.keys(powers)) {
      if (!allowedPowerKeys.has(k)) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Unsupported key in streakReset.effectivePowers: ${k}`);
      }
    }
    for (const intKey of ["streak", "speedBuffLevel", "thunderclapSlownessLevel", "onKillSpeedLevel", "onKillAbsorptionHearts", "onKillAbsorptionHp"]) {
      const v = powers[intKey];
      if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `effectivePowers.${intKey} must be a safe non-negative integer`);
      }
    }
    for (const numKey of ["flameStrikesDurationSeconds", "thunderclapSlownessDurationSeconds", "onKillSpeedDurationSeconds", "onKillAbsorptionDurationSeconds", "hunterRadarIntervalSeconds"]) {
      const v = powers[numKey];
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `effectivePowers.${numKey} must be a finite non-negative number`);
      }
    }
    for (const boolKey of ["inArena", "hasNightVision", "flameStrikesEnabled", "thunderclapCritsEnabled", "onKillHungerRefill", "onKillSaturationRefill", "phoenixDefianceEligible", "whiteWindTrail", "fieryAura", "civicBountyQualified"]) {
      if (typeof powers[boolKey] !== "boolean") {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `effectivePowers.${boolKey} must be a boolean`);
      }
    }
    return deepFreeze2(deepClone(obj));
  }
  importRecoveryState(state) {
    if (!state || typeof state !== "object" || Array.isArray(state)) {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Recovery state must be a non-null object");
    }
    const snap = state;
    const allowedRootKeys = /* @__PURE__ */ new Set(["version", "plazaRestorations", "combatLogEvidences"]);
    for (const k of Object.keys(snap)) {
      if (!allowedRootKeys.has(k)) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Unsupported root key in recovery state: ${k}`);
      }
    }
    if (snap.version !== 1 && snap.version !== 2) {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Unsupported recovery state version: ${String(snap.version)}`);
    }
    if (!Array.isArray(snap.plazaRestorations)) {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "plazaRestorations must be a required array");
    }
    if (!Array.isArray(snap.combatLogEvidences)) {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "combatLogEvidences must be a required array");
    }
    if (snap.plazaRestorations.length > 256 || snap.combatLogEvidences.length > 256) {
      throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Recovery registry exceeds bounded record count");
    }
    const newPendingPlaza = /* @__PURE__ */ new Map();
    const seenPlazaIds = /* @__PURE__ */ new Set();
    const seenPlazaRestorationIds = /* @__PURE__ */ new Set();
    for (const item2 of snap.plazaRestorations) {
      let plazaRecord;
      if (typeof item2 === "string" && snap.version === 1) {
        const id = item2.trim();
        if (id === "") {
          throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Invalid plazaRestorations entry: empty string");
        }
        if (seenPlazaIds.has(id)) {
          throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Duplicate plazaRestorations entry: ${id}`);
        }
        seenPlazaIds.add(id);
        const restorationId = `plz_${id}`;
        plazaRecord = deepFreeze2({
          restorationId,
          playerId: id,
          timestamp: 0,
          pending: true
        });
      } else if (item2 && typeof item2 === "object" && !Array.isArray(item2)) {
        const rec = item2;
        const allowedPlazaKeys = /* @__PURE__ */ new Set(["restorationId", "playerId", "timestamp", "sessionIdentity", "pending"]);
        for (const k of Object.keys(rec)) {
          if (!allowedPlazaKeys.has(k)) {
            throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Unsupported key in plazaRestoration: ${k}`);
          }
        }
        if (typeof rec.playerId !== "string" || rec.playerId.trim() === "" || rec.playerId.length > 256) {
          throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Invalid playerId in plazaRestoration");
        }
        if (typeof rec.restorationId !== "string" || rec.restorationId.trim() === "" || rec.restorationId.length > 512) {
          throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Invalid restorationId in plazaRestoration");
        }
        if (typeof rec.timestamp !== "number" || !Number.isSafeInteger(rec.timestamp) || rec.timestamp < 0) {
          throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Invalid timestamp in plazaRestoration");
        }
        if (rec.pending !== true || rec.sessionIdentity !== void 0 && (typeof rec.sessionIdentity !== "string" || !rec.sessionIdentity || rec.sessionIdentity.length > 256)) {
          throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Invalid restoration pending/session identity");
        }
        const pid = rec.playerId.trim();
        const rid = rec.restorationId.trim();
        if (seenPlazaIds.has(pid)) {
          throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Duplicate plazaRestorations playerId: ${pid}`);
        }
        if (seenPlazaRestorationIds.has(rid)) {
          throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Duplicate plazaRestorations restorationId: ${rid}`);
        }
        seenPlazaIds.add(pid);
        seenPlazaRestorationIds.add(rid);
        plazaRecord = deepFreeze2({
          restorationId: rid,
          playerId: pid,
          timestamp: rec.timestamp,
          sessionIdentity: typeof rec.sessionIdentity === "string" ? rec.sessionIdentity : void 0,
          pending: true
        });
      } else {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Invalid plazaRestorations item");
      }
      newPendingPlaza.set(plazaRecord.playerId, plazaRecord);
    }
    const newCombatLog = /* @__PURE__ */ new Map();
    const seenVictims = /* @__PURE__ */ new Set();
    const seenSettlements = /* @__PURE__ */ new Set();
    for (const ev of snap.combatLogEvidences) {
      if (!ev || typeof ev !== "object" || Array.isArray(ev)) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Invalid combatLogEvidences entry: not an object");
      }
      const record = ev;
      const allowedEvidenceKeys = /* @__PURE__ */ new Set([
        "settlementId",
        "victimAccountId",
        "victimDisplayName",
        "attackerAccountId",
        "attackerDisplayName",
        "timestamp",
        "streakReset",
        "pendingGrave",
        "pendingSettlement",
        "sessionIdentity"
      ]);
      for (const k of Object.keys(record)) {
        if (!allowedEvidenceKeys.has(k)) {
          throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Unsupported or monetary key in combatLogEvidence: ${k}`);
        }
      }
      if (typeof record.victimAccountId !== "string" || record.victimAccountId.trim() === "") {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "victimAccountId must be a non-empty string");
      }
      if (typeof record.settlementId !== "string" || record.settlementId.trim() === "") {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "settlementId must be a non-empty string");
      }
      if (typeof record.timestamp !== "number" || !Number.isSafeInteger(record.timestamp) || record.timestamp < 0) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Invalid timestamp in combatLogEvidence");
      }
      if (typeof record.pendingGrave !== "boolean" || typeof record.pendingSettlement !== "boolean") {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "pending flags must be booleans");
      }
      for (const key of ["victimAccountId", "settlementId", "victimDisplayName", "attackerAccountId", "attackerDisplayName", "sessionIdentity"]) {
        const value = record[key];
        if (value !== void 0 && (typeof value !== "string" || !value.trim() || value.length > 512)) {
          throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Invalid evidence string ${key}`);
        }
      }
      const victimId = record.victimAccountId.trim();
      const settlementId = record.settlementId.trim();
      if (seenVictims.has(victimId)) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Duplicate victimAccountId in recovery import: ${victimId}`);
      }
      if (seenSettlements.has(settlementId)) {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", `Duplicate settlementId in recovery import: ${settlementId}`);
      }
      seenVictims.add(victimId);
      seenSettlements.add(settlementId);
      const validatedStreakReset = this.validateStreakResetResult(record.streakReset);
      if (validatedStreakReset.newState.accountId !== victimId || validatedStreakReset.cause !== "TAGGED_DISCONNECT_EXECUTION") {
        throw new CombatRuntimeError("MALFORMED_RECOVERY_STATE", "Reset evidence does not belong to tagged-disconnect victim");
      }
      const validRecord = deepFreeze2({
        settlementId,
        victimAccountId: victimId,
        victimDisplayName: typeof record.victimDisplayName === "string" ? record.victimDisplayName : void 0,
        attackerAccountId: typeof record.attackerAccountId === "string" ? record.attackerAccountId : void 0,
        attackerDisplayName: typeof record.attackerDisplayName === "string" ? record.attackerDisplayName : void 0,
        timestamp: record.timestamp,
        streakReset: validatedStreakReset,
        pendingGrave: record.pendingGrave,
        pendingSettlement: record.pendingSettlement,
        sessionIdentity: typeof record.sessionIdentity === "string" ? record.sessionIdentity : void 0
      });
      newCombatLog.set(validRecord.victimAccountId, validRecord);
    }
    this.pendingPlazaRestorations.clear();
    for (const [k, v] of newPendingPlaza.entries()) {
      this.pendingPlazaRestorations.set(k, v);
    }
    this.combatLogEvidences.clear();
    for (const [k, v] of newCombatLog.entries()) {
      this.combatLogEvidences.set(k, v);
    }
  }
  acknowledgeCombatLogConsequence(victimId, settlementId, completed, sessionIdentity) {
    const accountId = this.resolveAccountId(victimId);
    const existing = this.combatLogEvidences.get(accountId);
    if (!existing || existing.settlementId !== settlementId) {
      return {
        acknowledged: false,
        remainingPendingGrave: false,
        remainingPendingSettlement: false
      };
    }
    if (existing.sessionIdentity && sessionIdentity && existing.sessionIdentity !== sessionIdentity) {
      return {
        acknowledged: false,
        remainingPendingGrave: existing.pendingGrave,
        remainingPendingSettlement: existing.pendingSettlement
      };
    }
    const updatedPendingGrave = completed.grave === true ? false : existing.pendingGrave;
    const updatedPendingSettlement = completed.settlement === true ? false : existing.pendingSettlement;
    if (!updatedPendingGrave && !updatedPendingSettlement) {
      this.combatLogEvidences.delete(accountId);
      return {
        acknowledged: true,
        remainingPendingGrave: false,
        remainingPendingSettlement: false
      };
    }
    const updated = deepFreeze2({
      ...existing,
      pendingGrave: updatedPendingGrave,
      pendingSettlement: updatedPendingSettlement
    });
    this.combatLogEvidences.set(accountId, updated);
    return {
      acknowledged: true,
      remainingPendingGrave: updatedPendingGrave,
      remainingPendingSettlement: updatedPendingSettlement
    };
  }
  // --------------------------------------------------------------------------
  // Zone Classification
  // --------------------------------------------------------------------------
  classifyZone(location, dimension = this.config.dimension) {
    return classifyCombatZone(location, dimension, this.config);
  }
  // --------------------------------------------------------------------------
  // Health & Durability Helpers
  // --------------------------------------------------------------------------
  setPlayerHealth(playerId, hp) {
    const clamped = Math.max(0, Math.min(20, hp));
    this.playerHealthMap.set(playerId, clamped);
  }
  setNativePlayerHealth(playerId, hp) {
    const clamped = Math.max(0, Math.min(20, hp));
    this.playerHealthMap.set(playerId, clamped);
    if (this.env?.setPlayerHealth) {
      this.env.setPlayerHealth(playerId, clamped);
    }
  }
  getPlayerHealth(playerId) {
    if (this.env?.getPlayerHealth) {
      const live = this.env.getPlayerHealth(playerId);
      if (live && typeof live.currentValue === "number") {
        return { currentValue: live.currentValue, effectiveMax: live.effectiveMax ?? 20 };
      }
    }
    const tracked = this.playerHealthMap.get(playerId);
    if (tracked !== void 0) {
      return { currentValue: tracked, effectiveMax: 20 };
    }
    return { currentValue: 20, effectiveMax: 20 };
  }
  snapshotArmorDurability(playerId, timestamp = Date.now()) {
    if (this.env?.getArmorDurability) {
      const snap = this.env.getArmorDurability(playerId);
      if (isValidArmorSnapshot(snap, playerId)) {
        this.durabilitySnapshots.set(playerId, deepFreeze2(deepClone(snap)));
        return true;
      }
    }
    return false;
  }
  validateArenaEquipment(playerId) {
    if (!this.env) {
      return { qualified: false, reason: "ARMOR_CUSTODY_PORT_UNAVAILABLE" };
    }
    if (this.config.allowEquipmentWear) {
      return this.env.isArenaCustodyQualified?.(playerId) === true && !!this.env.getPlayerHealth(playerId) ? { qualified: true } : { qualified: false, reason: "ARENA_KNOCKOUT_INVENTORY_PROTECTION_NOT_QUALIFIED" };
    }
    if (!this.env.getArmorDurability || !this.env.setArmorDurability) {
      return { qualified: false, reason: "ARMOR_CUSTODY_PORT_UNAVAILABLE" };
    }
    if (typeof this.env.isArenaCustodyQualified !== "function" || !this.env.isArenaCustodyQualified(playerId)) {
      return { qualified: false, reason: "ARENA_CUSTODY_NOT_QUALIFIED" };
    }
    const snap = this.env.getArmorDurability(playerId);
    if (!isValidArmorSnapshot(snap, playerId)) {
      return { qualified: false, reason: "ARMOR_SNAPSHOT_FAILED" };
    }
    return { qualified: true };
  }
  restoreArmorDurability(playerId) {
    if (this.config.allowEquipmentWear) return;
    const snap = this.durabilitySnapshots.get(playerId);
    if (!snap) return;
    if (this.env?.setArmorDurability) {
      this.env.setArmorDurability(playerId, snap);
    }
  }
  // --------------------------------------------------------------------------
  // Streak State Management
  // --------------------------------------------------------------------------
  getStreakState(playerId) {
    const accountId = this.resolveAccountId(playerId);
    let state = this.streakStates.get(accountId);
    if (!state) {
      state = createInitialStreakState(accountId);
      this.streakStates.set(accountId, state);
    }
    return state;
  }
  setStreakState(playerId, state) {
    this.streakStates.set(this.resolveAccountId(playerId), state);
  }
  // --------------------------------------------------------------------------
  // Identity Resolution & Registration
  // --------------------------------------------------------------------------
  bindPlayerIdentity(entityId, accountId) {
    if (!entityId || !accountId) return;
    this.entityToAccount.set(entityId, accountId);
    this.accountToEntity.set(accountId, entityId);
    const matchId = this.playerToMatchId.get(accountId) ?? this.playerToMatchId.get(entityId);
    if (matchId) {
      this.playerToMatchId.set(entityId, matchId);
      this.playerToMatchId.set(accountId, matchId);
    }
  }
  unbindPlayerIdentity(id) {
    const acc = this.entityToAccount.get(id);
    const ent = this.accountToEntity.get(id);
    if (acc) {
      this.entityToAccount.delete(id);
      this.accountToEntity.delete(acc);
      this.playerToMatchId.delete(id);
    }
    if (ent) {
      this.accountToEntity.delete(id);
      this.entityToAccount.delete(ent);
      this.playerToMatchId.delete(ent);
    }
  }
  resolveAccountId(id) {
    return this.entityToAccount.get(id) ?? (this.config.resolveAccountId ? this.config.resolveAccountId(id) ?? id : id);
  }
  resolveEntityId(id) {
    return this.accountToEntity.get(id) ?? (this.config.resolveEntityId ? this.config.resolveEntityId(id) ?? id : id);
  }
  // --------------------------------------------------------------------------
  // Match Registration & Lifecycle
  // --------------------------------------------------------------------------
  registerMatch(match) {
    this.matches.set(match.matchId, match);
    for (const p of match.participants) {
      this.playerToMatchId.set(p.playerId, match.matchId);
      const entityId = this.resolveEntityId(p.playerId);
      if (entityId && entityId !== p.playerId) {
        this.playerToMatchId.set(entityId, match.matchId);
      }
      const accountId = this.resolveAccountId(p.playerId);
      if (accountId && accountId !== p.playerId) {
        this.playerToMatchId.set(accountId, match.matchId);
      }
    }
  }
  getMatch(matchId) {
    return this.matches.get(matchId);
  }
  getPlayerActiveMatch(playerId) {
    let matchId = this.playerToMatchId.get(playerId);
    if (!matchId) {
      const acc = this.resolveAccountId(playerId);
      if (acc && acc !== playerId) {
        matchId = this.playerToMatchId.get(acc);
      }
    }
    if (!matchId) return void 0;
    return this.matches.get(matchId);
  }
  enforceArenaBoundaries() {
    if (!this.config.arenaNativeDeaths || !this.config.arenaTeamSpawns) return;
    for (const match of this.matches.values()) {
      if (match.state !== "STAGING" && match.state !== "ACTIVE") continue;
      for (const participant of match.participants) {
        if (participant.isDisconnected || participant.isEliminated || this.eliminatedFighters.has(participant.playerId)) {
          this.unavailableArenaPositions.delete(participant.playerId);
          continue;
        }
        const observed = this.env?.getPlayerPosition?.(participant.playerId);
        if (!observed) {
          const misses = (this.unavailableArenaPositions.get(participant.playerId) ?? 0) + 1;
          this.unavailableArenaPositions.set(participant.playerId, misses);
          if (misses > 2) throw new CombatRuntimeError("ARENA_FIGHTER_UNAVAILABLE", "Cannot verify a registered fighter location");
          continue;
        }
        this.unavailableArenaPositions.delete(participant.playerId);
        if (observed.dimension === this.config.dimension && isInsideBoundingBox(observed.location, this.config.arenaBounds) && (!this.config.arenaFloorSections || this.config.arenaFloorSections.some((section) => isInsideBoundingBox(observed.location, section)))) continue;
        const index = match.participants.filter((p) => p.team === participant.team).findIndex((p) => p.playerId === participant.playerId);
        const start = this.config.arenaTeamSpawns[participant.team][index];
        if (!start || this.env?.isSafeArenaSpawn?.(start, this.config.dimension) !== true) throw new CombatRuntimeError("ARENA_RETURN_UNAVAILABLE", "Fighter return location is obstructed or unloaded");
        this.env.teleportPlayer(participant.playerId, start, this.config.dimension);
        const returned = this.env.getPlayerPosition?.(participant.playerId);
        if (!returned || returned.dimension !== this.config.dimension || Math.hypot(returned.location.x - start.x, returned.location.y - start.y, returned.location.z - start.z) > 0.25)
          throw new CombatRuntimeError("ARENA_RETURN_UNVERIFIED", "Fighter return could not be verified");
      }
    }
  }
  canArenaPlayersFight(attackerId, targetId) {
    const match = this.getPlayerActiveMatch(attackerId), targetMatch = this.getPlayerActiveMatch(targetId);
    if (!match || match.state !== "ACTIVE" || targetMatch?.matchId !== match.matchId) return false;
    const a = getParticipant(match, this.resolveAccountId(attackerId)) ?? getParticipant(match, attackerId);
    const b = getParticipant(match, this.resolveAccountId(targetId)) ?? getParticipant(match, targetId);
    if (!a || !b || a.team === b.team || a.isEliminated || b.isEliminated || a.isDisconnected || b.isDisconnected || this.eliminatedFighters.has(a.playerId) || this.eliminatedFighters.has(b.playerId)) return false;
    return [attackerId, targetId].every((id) => {
      const p = this.env?.getPlayerPosition?.(id);
      return !!p && this.classifyZone(p.location, p.dimension) === "ARENA";
    });
  }
  isLiveArenaFighter(playerId) {
    const match = this.getPlayerActiveMatch(playerId);
    if (!match || match.state !== "ACTIVE") return false;
    const participant = getParticipant(match, this.resolveAccountId(playerId)) ?? getParticipant(match, playerId);
    const p = this.env?.getPlayerPosition?.(playerId);
    return !!participant && !participant.isEliminated && !participant.isDisconnected && !this.eliminatedFighters.has(participant.playerId) && !!p && this.classifyZone(p.location, p.dimension) === "ARENA";
  }
  startStagingMatch(matchId, timestamp = Date.now()) {
    const match = this.matches.get(matchId);
    if (!match) throw new CombatRuntimeError("MATCH_NOT_FOUND", `Match ${matchId} not registered`);
    if (match.state !== "QUEUED") {
      throw new CombatRuntimeError("INVALID_MATCH_STATE", `Cannot stage match in state ${match.state}`);
    }
    const capturedSnapshots = /* @__PURE__ */ new Map();
    for (const p of match.participants) {
      const val = this.validateArenaEquipment(p.playerId);
      if (!val.qualified) {
        throw new CombatRuntimeError(
          "CUSTODY_ADMISSION_FAILED",
          `Participant ${p.playerId} failed arena custody validation: ${val.reason}`
        );
      }
      if (this.config.allowEquipmentWear) continue;
      if (!this.env?.getArmorDurability) {
        throw new CombatRuntimeError(
          "CUSTODY_ADMISSION_FAILED",
          `Participant ${p.playerId} missing getArmorDurability port`
        );
      }
      const snap = this.env.getArmorDurability(p.playerId);
      if (!snap || typeof snap.timestamp !== "number" || !Array.isArray(snap.pieces) || snap.playerId !== p.playerId) {
        throw new CombatRuntimeError(
          "CUSTODY_ADMISSION_FAILED",
          `Participant ${p.playerId} failed armor snapshot capture`
        );
      }
      capturedSnapshots.set(p.playerId, deepClone(snap));
    }
    const starts = this.config.arenaTeamSpawns;
    const placements = starts ? match.participants.map((p) => {
      const index = match.participants.filter((other) => other.team === p.team).findIndex((other) => other.playerId === p.playerId);
      const location = starts[p.team]?.[index];
      if (!location || this.env?.isSafeArenaSpawn?.(location, this.config.dimension) !== true) throw new CombatRuntimeError("STAGING_LOCATION_UNAVAILABLE", "The reviewed fighter spawn is obstructed or unloaded");
      return { playerId: p.playerId, location };
    }) : [];
    if (starts && this.env?.isSafeArenaSpawn?.(this.config.safePlazaSpawn, this.config.dimension) !== true) throw new CombatRuntimeError("STAGING_LOCATION_UNAVAILABLE", "Entryway return location is obstructed or unloaded");
    for (const [pid, snap] of capturedSnapshots.entries()) {
      this.durabilitySnapshots.set(pid, snap);
    }
    const updated = startStaging(match, timestamp);
    this.matches.set(matchId, updated);
    for (const p of match.participants) {
      this.suppressAllPerks(p.playerId);
    }
    for (const placement of placements) {
      this.env.teleportPlayer(placement.playerId, placement.location, this.config.dimension);
      const actual = this.env.getPlayerPosition?.(placement.playerId);
      if (!actual || actual.dimension !== this.config.dimension || Math.hypot(actual.location.x - placement.location.x, actual.location.y - placement.location.y, actual.location.z - placement.location.z) > 0.25) throw new CombatRuntimeError("STAGING_TELEPORT_UNVERIFIED", "Fighter teleport could not be verified");
    }
    return updated;
  }
  cancelStagingMatch(matchId, reason, timestamp = Date.now()) {
    const match = this.matches.get(matchId);
    if (!match) throw new CombatRuntimeError("MATCH_NOT_FOUND", `Match ${matchId} not registered`);
    if (match.state !== "QUEUED" && match.state !== "STAGING") {
      throw new CombatRuntimeError("INVALID_MATCH_STATE", `Cannot cancel match in state ${match.state}`);
    }
    const updated = cancelMatch(match, reason, timestamp);
    this.matches.set(matchId, updated);
    if (this.config.arenaTeamSpawns) for (const p of match.participants) this.enqueueDeferredMutation({ type: "TELEPORT", targetId: p.playerId, location: this.config.safePlazaSpawn, dimension: this.config.dimension, timestamp });
    this.cleanupMatch(matchId, timestamp);
    return updated;
  }
  startCombatMatch(matchId, timestamp = Date.now()) {
    let match = this.matches.get(matchId);
    if (!match) throw new CombatRuntimeError("MATCH_NOT_FOUND", `Match ${matchId} not registered`);
    if (match.state === "QUEUED") {
      match = this.startStagingMatch(matchId, timestamp);
    }
    if (match.state === "STAGING") {
      for (const p of match.participants) {
        const val = this.validateArenaEquipment(p.playerId);
        if (!val.qualified) {
          throw new CombatRuntimeError(
            "CUSTODY_ADMISSION_FAILED",
            `Participant ${p.playerId} failed active arena custody qualification: ${val.reason}`
          );
        }
        const snap = this.durabilitySnapshots.get(p.playerId);
        if (!this.config.allowEquipmentWear && (!snap || typeof snap.timestamp !== "number" || !Array.isArray(snap.pieces) || snap.playerId !== p.playerId)) {
          throw new CombatRuntimeError(
            "CUSTODY_ADMISSION_FAILED",
            `Participant ${p.playerId} missing verified armor durability snapshot`
          );
        }
      }
    } else {
      throw new CombatRuntimeError(
        "INVALID_MATCH_STATE",
        `Cannot start combat for match in state ${match.state}`
      );
    }
    const updated = startCombat(match, timestamp);
    this.matches.set(matchId, updated);
    for (const p of match.participants) {
      if (p.isDisconnected) continue;
      this.setPlayerHealth(p.playerId, 20);
      this.enqueueDeferredMutation({
        type: "RESTORE_HEALTH_SATURATION",
        targetId: p.playerId,
        hp: 20,
        saturation: 20,
        timestamp
      });
      this.suppressAllPerks(p.playerId);
    }
    return updated;
  }
  cancelMatch(matchId, reason, timestamp = Date.now()) {
    const match = this.matches.get(matchId);
    if (!match) throw new CombatRuntimeError("MATCH_NOT_FOUND", `Match ${matchId} not registered`);
    const updated = cancelMatch(match, reason, timestamp);
    this.matches.set(matchId, updated);
    this.cleanupMatch(matchId, timestamp);
    return updated;
  }
  // --------------------------------------------------------------------------
  // Disconnect & Reconnect Handling
  // --------------------------------------------------------------------------
  handlePlayerDisconnect(playerId, timestamp = Date.now(), sessionIdentity, externalWildernessConsequence = false) {
    const match = this.getPlayerActiveMatch(playerId);
    const wasTagged = this.isCombatTagged(playerId, timestamp);
    if (match) {
      const accountId = this.resolveAccountId(playerId);
      const participantId = match.participants.some((p) => p.playerId === accountId) ? accountId : playerId;
      if (match.state === "ACTIVE") {
        const updated = recordDisconnect(match, participantId, timestamp);
        this.matches.set(match.matchId, updated);
        this.eliminatedFighters.add(participantId);
        this.eliminatedFighters.add(playerId);
        const restorationId = `plz_${playerId}_${timestamp}`;
        const plazaRecord = deepFreeze2({
          restorationId,
          playerId,
          timestamp,
          pending: true
        });
        if (!this.pendingPlazaRestorations.has(playerId)) this.pendingPlazaRestorations.set(playerId, { ...plazaRecord, sessionIdentity });
        if (updated.state === "GG") {
          this.handleGGTransition(updated, timestamp);
        }
        return {
          playerId,
          inArena: true,
          wasCombatTagged: wasTagged,
          match: updated
        };
      } else if (match.state === "QUEUED" || match.state === "STAGING") {
        const updated = cancelMatch(match, `Player ${playerId} disconnected before combat`, timestamp);
        this.matches.set(match.matchId, updated);
        this.cleanupMatch(match.matchId, timestamp);
        return {
          playerId,
          inArena: true,
          wasCombatTagged: wasTagged,
          match: updated
        };
      } else {
        const restorationId = `plz_${playerId}_${timestamp}`;
        const plazaRecord = deepFreeze2({
          restorationId,
          playerId,
          timestamp,
          pending: true
        });
        if (!this.pendingPlazaRestorations.has(playerId)) this.pendingPlazaRestorations.set(playerId, { ...plazaRecord, sessionIdentity });
        return {
          playerId,
          inArena: true,
          wasCombatTagged: wasTagged,
          match
        };
      }
    }
    if (wasTagged && externalWildernessConsequence) {
      const accountId = this.resolveAccountId(playerId);
      this.clearCombatTag(playerId);
      if (accountId !== playerId) this.clearCombatTag(accountId);
      return { playerId, inArena: false, wasCombatTagged: true };
    }
    if (wasTagged) {
      const accountId = this.resolveAccountId(playerId);
      const streakState = this.getStreakState(accountId);
      const streakReset = processStreakReset(streakState, "TAGGED_DISCONNECT_EXECUTION");
      this.setStreakState(accountId, streakReset.newState);
      const tag = this.getCombatTag(playerId, timestamp) ?? this.getCombatTag(accountId, timestamp);
      this.clearCombatTag(playerId);
      if (accountId !== playerId) this.clearCombatTag(accountId);
      const existingEvidence = this.combatLogEvidences.get(accountId) ?? this.combatLogEvidences.get(playerId);
      if (existingEvidence && (existingEvidence.pendingGrave || existingEvidence.pendingSettlement)) {
        this.enqueueDeferredMutation({
          type: "BROADCAST_MESSAGE",
          message: `\xA7c[COMBAT LOG] ${streakState.displayName || accountId} disconnected while combat tagged! Combat log penalty applied.`,
          timestamp
        });
        return {
          playerId,
          inArena: false,
          wasCombatTagged: true,
          streakReset,
          evidence: deepClone(existingEvidence)
        };
      }
      const settlementId = `clog_${accountId}_${timestamp}`;
      const evidence = deepFreeze2({
        settlementId,
        sessionIdentity,
        victimAccountId: accountId,
        victimDisplayName: streakState.displayName || accountId,
        attackerAccountId: tag?.opponentId ? this.resolveAccountId(tag.opponentId) : void 0,
        timestamp,
        streakReset,
        pendingGrave: true,
        pendingSettlement: true
      });
      this.combatLogEvidences.set(accountId, evidence);
      this.enqueueDeferredMutation({
        type: "BROADCAST_MESSAGE",
        message: `\xA7c[COMBAT LOG] ${streakState.displayName || accountId} disconnected while combat tagged! Combat log penalty applied.`,
        timestamp
      });
      return {
        playerId,
        inArena: false,
        wasCombatTagged: true,
        streakReset,
        evidence: deepClone(evidence)
      };
    }
    return {
      playerId,
      inArena: false,
      wasCombatTagged: false
    };
  }
  handlePlayerReconnect(playerId) {
    const plazaRecord = this.pendingPlazaRestorations.get(playerId);
    const isPlazaRecovery = Boolean(plazaRecord && plazaRecord.pending);
    const combatLogEvidence = this.combatLogEvidences.get(this.resolveAccountId(playerId));
    const isFullyExecuted = Boolean(
      combatLogEvidence && !combatLogEvidence.pendingGrave && !combatLogEvidence.pendingSettlement
    );
    return {
      playerId,
      restoredAtPlaza: false,
      healthRestored: false,
      restorationPending: isPlazaRecovery,
      restorationScheduled: false,
      restorationId: plazaRecord?.restorationId,
      combatLogExecuted: isFullyExecuted,
      evidence: combatLogEvidence ? deepClone(combatLogEvidence) : void 0
    };
  }
  // --------------------------------------------------------------------------
  // Pre-Hurt Event Handling (Zero-Loss & Phoenix Interception)
  // --------------------------------------------------------------------------
  resolveTick(event, timestamp) {
    if (event.resolutionTick !== void 0) {
      if (typeof event.resolutionTick !== "number" || !Number.isSafeInteger(event.resolutionTick) || event.resolutionTick < 0) {
        throw new CombatRuntimeError(
          "INVALID_RESOLUTION_TICK",
          `resolutionTick must be a safe non-negative integer, got: ${String(event.resolutionTick)}`
        );
      }
      return event.resolutionTick;
    }
    if (typeof timestamp !== "number" || !Number.isSafeInteger(timestamp) || timestamp < 0) {
      throw new CombatRuntimeError(
        "INVALID_RESOLUTION_TICK",
        `timestamp must be a safe non-negative integer, got: ${String(timestamp)}`
      );
    }
    return timestamp;
  }
  recordKnockoutHistory(playerId, team, matchId, tick) {
    let history = this.recentKnockoutsByMatch.get(matchId);
    if (!history) {
      history = [];
      this.recentKnockoutsByMatch.set(matchId, history);
    }
    const pruned = history.filter((k) => k.tick === tick);
    pruned.push({ playerId, team, matchId, tick });
    if (pruned.length > 32) {
      pruned.splice(0, pruned.length - 32);
    }
    this.recentKnockoutsByMatch.set(matchId, pruned);
  }
  handleEntityHurtBefore(event, timestamp = Date.now()) {
    const hurtId = event.hurtEntityId;
    const zone = this.classifyZone(event.hurtLocation, event.hurtDimension);
    const tick = this.resolveTick(event, timestamp);
    if (this.config.arenaNativeDeaths) {
      const match2 = this.getPlayerActiveMatch(hurtId), attackerId2 = event.damageSource.damagingEntityId;
      const attackerMatch = attackerId2 ? this.getPlayerActiveMatch(attackerId2) : void 0;
      const attackerPosition = attackerId2 ? this.env?.getPlayerPosition?.(attackerId2) : void 0;
      const attackerInside = attackerPosition && this.classifyZone(attackerPosition.location, attackerPosition.dimension) === "ARENA";
      const staged = (candidate) => !!candidate && ["STAGING", "ACTIVE", "GG"].includes(candidate.state);
      if (zone === "ARENA" || staged(match2) || attackerInside || staged(attackerMatch)) {
        const cancel = (action) => {
          event.cancel = true;
          return { action, cancelled: true, match: match2 };
        };
        if (zone !== "ARENA" || !match2 || match2.state !== "ACTIVE") return cancel("ARENA_OUTSIDER_CANCELLED");
        const target = getParticipant(match2, this.resolveAccountId(hurtId)) ?? getParticipant(match2, hurtId);
        if (!target || target.isEliminated || target.isDisconnected || this.eliminatedFighters.has(target.playerId)) return cancel("ARENA_ELIMINATED_CANCELLED");
        if (event.damageSource.cause === "magic") return { action: "ARENA_NATIVE_DAMAGE", cancelled: false, match: match2 };
        if ((event.damageSource.isProjectile || event.damageSource.cause === "projectile") && !attackerId2) return cancel("ARENA_OUTSIDER_CANCELLED");
        if (attackerId2) {
          if (!attackerInside || attackerMatch?.matchId !== match2.matchId) return cancel("ARENA_OUTSIDER_CANCELLED");
          const attacker = getParticipant(match2, this.resolveAccountId(attackerId2)) ?? getParticipant(match2, attackerId2);
          if (!attacker || attacker.isEliminated || attacker.isDisconnected || this.eliminatedFighters.has(attacker.playerId)) return cancel("ARENA_ELIMINATED_CANCELLED");
          if (attacker.team === target.team) return cancel("ARENA_FRIENDLY_FIRE_CANCELLED");
        }
        return { action: "ARENA_NATIVE_DAMAGE", cancelled: false, match: match2 };
      }
    }
    if (zone === "PLAZA_SAFE") {
      const attackerId2 = event.damageSource.damagingEntityId;
      if (this.config.isBountyCombatAllowed?.(hurtId, attackerId2)) {
        return {
          action: "WILDERNESS_STANDARD_HIT",
          cancelled: false
        };
      }
      event.cancel = true;
      return {
        action: "PLAZA_SAFE_CANCELLED",
        cancelled: true
      };
    }
    const match = this.getPlayerActiveMatch(hurtId);
    if (zone === "ARENA") {
      if (!match) {
        event.cancel = true;
        return { action: "ARENA_OUTSIDER_CANCELLED", cancelled: true };
      }
      const attackerId2 = event.damageSource.damagingEntityId;
      if (attackerId2) {
        const attackerMatch = this.getPlayerActiveMatch(attackerId2);
        if (!attackerMatch || attackerMatch.matchId !== match.matchId) {
          event.cancel = true;
          return { action: "ARENA_OUTSIDER_CANCELLED", cancelled: true };
        }
        const hurtAccount2 = this.resolveAccountId(hurtId);
        const hurtPart2 = getParticipant(match, hurtAccount2) ?? getParticipant(match, hurtId);
        const attackerAccount = attackerId2 ? this.resolveAccountId(attackerId2) : void 0;
        const attackerPart = attackerAccount ? getParticipant(match, attackerAccount) ?? getParticipant(match, attackerId2) : void 0;
        if (hurtPart2 && attackerPart && hurtPart2.team === attackerPart.team) {
          event.cancel = true;
          return { action: "ARENA_FRIENDLY_FIRE_CANCELLED", cancelled: true, match };
        }
        const matchHistory = this.recentKnockoutsByMatch.get(match.matchId) ?? [];
        const attackerParticipantId = attackerPart?.playerId ?? attackerId2;
        if (attackerPart?.isEliminated || attackerPart?.isDisconnected || this.eliminatedFighters.has(attackerId2) || this.eliminatedFighters.has(attackerParticipantId)) {
          const isAttackerRecentInSameTick = matchHistory.some(
            (k) => (k.playerId === attackerId2 || k.playerId === attackerParticipantId) && k.tick === tick
          );
          if (!isAttackerRecentInSameTick) {
            event.cancel = true;
            return { action: "ARENA_ELIMINATED_CANCELLED", cancelled: true, match };
          }
        }
      }
      const hurtAccount = this.resolveAccountId(hurtId);
      const hurtPart = getParticipant(match, hurtAccount) ?? getParticipant(match, hurtId);
      const hurtParticipantId = hurtPart?.playerId ?? hurtId;
      if (hurtPart?.isEliminated || hurtPart?.isDisconnected || this.eliminatedFighters.has(hurtId) || this.eliminatedFighters.has(hurtParticipantId)) {
        event.cancel = true;
        return { action: "ARENA_ELIMINATED_CANCELLED", cancelled: true, match };
      }
      if (match.state === "SETTLED") {
        event.cancel = true;
        return { action: "ARENA_GG_PHASE_CANCELLED", cancelled: true, match };
      }
      if (match.state === "GG") {
        const { currentValue: currentHp3 } = this.getPlayerHealth(hurtId);
        const isLethal3 = projectedHealthAfterHit(event, currentHp3) <= 0;
        if (!isLethal3) {
          event.cancel = true;
          return { action: "ARENA_GG_PHASE_CANCELLED", cancelled: true, match };
        }
        const matchHistory = this.recentKnockoutsByMatch.get(match.matchId) ?? [];
        const ggTick = this.matchGGTransitionTick.get(match.matchId);
        const isSameTickGG = ggTick !== void 0 && ggTick === tick;
        const isAttackerSimultaneous = Boolean(
          attackerId2 && matchHistory.some((k) => k.playerId === attackerId2 && k.tick === tick)
        );
        if (match.outcome === "DRAW" || !isSameTickGG || !isAttackerSimultaneous) {
          event.cancel = true;
          return { action: "ARENA_GG_PHASE_CANCELLED", cancelled: true, match };
        }
        event.cancel = true;
        this.recordKnockoutHistory(hurtId, hurtPart?.team ?? "unknown", match.matchId, tick);
        this.eliminatedFighters.add(hurtId);
        const updatedParticipants = match.participants.map((p) => {
          if (p.playerId === hurtId || p.playerId === hurtParticipantId) {
            return { ...p, isEliminated: true, eliminatedAt: timestamp };
          }
          return p;
        });
        const teamASurvivors = updatedParticipants.filter((p) => p.team === "team_a" && !p.isEliminated && !p.isDisconnected);
        const teamBSurvivors = updatedParticipants.filter((p) => p.team === "team_b" && !p.isEliminated && !p.isDisconnected);
        let updatedOutcome = match.outcome;
        if (teamASurvivors.length === 0 && teamBSurvivors.length === 0) {
          updatedOutcome = "DRAW";
        } else if (teamASurvivors.length === 0 && teamBSurvivors.length > 0) {
          updatedOutcome = "team_b";
        } else if (teamBSurvivors.length === 0 && teamASurvivors.length > 0) {
          updatedOutcome = "team_a";
        }
        const updatedMatch = Object.freeze({
          ...match,
          participants: updatedParticipants,
          outcome: updatedOutcome
        });
        this.matches.set(match.matchId, updatedMatch);
        this.setPlayerHealth(hurtId, 20);
        this.enqueueDeferredMutation({
          type: "RESTORE_HEALTH_SATURATION",
          targetId: hurtId,
          hp: 20,
          saturation: 20,
          timestamp
        });
        return {
          action: updatedOutcome === "DRAW" ? "ARENA_SIMULTANEOUS_KO" : "ARENA_ZERO_LOSS_KO",
          cancelled: true,
          match: updatedMatch,
          deferredMutations: [...this.deferredMutations]
        };
      }
      if (match.state !== "ACTIVE") {
        event.cancel = true;
        return { action: "ARENA_OUTSIDER_CANCELLED", cancelled: true, match };
      }
      const { currentValue: currentHp2 } = this.getPlayerHealth(hurtId);
      const isLethal2 = projectedHealthAfterHit(event, currentHp2) <= 0;
      if (isLethal2) {
        event.cancel = true;
        this.recordKnockoutHistory(hurtParticipantId, hurtPart?.team ?? "unknown", match.matchId, tick);
        this.eliminatedFighters.add(hurtId);
        this.eliminatedFighters.add(hurtParticipantId);
        if (hurtAccount) this.eliminatedFighters.add(hurtAccount);
        const tempMatch = recordKnockout(match, hurtParticipantId, timestamp);
        const teamASurvivors = tempMatch.participants.filter((p) => p.team === "team_a" && !p.isEliminated && !p.isDisconnected);
        const teamBSurvivors = tempMatch.participants.filter((p) => p.team === "team_b" && !p.isEliminated && !p.isDisconnected);
        let updatedMatch;
        if (teamASurvivors.length === 0 && teamBSurvivors.length === 0) {
          updatedMatch = Object.freeze({
            ...tempMatch,
            outcome: "DRAW"
          });
        } else {
          updatedMatch = tempMatch;
        }
        if (updatedMatch.state === "GG") {
          this.matchGGTransitionTick.set(match.matchId, tick);
        }
        this.matches.set(match.matchId, updatedMatch);
        this.setPlayerHealth(hurtId, 20);
        this.enqueueDeferredMutation({
          type: "RESTORE_HEALTH_SATURATION",
          targetId: hurtId,
          hp: 20,
          saturation: 20,
          timestamp
        });
        if (updatedMatch.state === "ACTIVE") {
          this.enqueueDeferredMutation({
            type: "TELEPORT",
            targetId: hurtId,
            location: this.config.arenaSpectatorSpawn,
            dimension: this.config.dimension,
            timestamp
          });
          this.enqueueDeferredMutation({
            type: "SEND_MESSAGE",
            targetId: hurtId,
            message: "\xA7e[COLOSSEUM] You have been knocked out! Spectating teammate...",
            timestamp
          });
        } else if (updatedMatch.state === "GG") {
          this.handleGGTransition(updatedMatch, timestamp);
        }
        return {
          action: updatedMatch.outcome === "DRAW" ? "ARENA_SIMULTANEOUS_KO" : "ARENA_ZERO_LOSS_KO",
          cancelled: true,
          match: updatedMatch,
          deferredMutations: [...this.deferredMutations]
        };
      } else {
        const newHp2 = Math.max(1, projectedHealthAfterHit(event, currentHp2));
        this.setPlayerHealth(hurtId, newHp2);
        this.enqueueDeferredMutation({
          type: "RESTORE_ARMOR_DURABILITY",
          targetId: hurtId,
          timestamp
        });
        return {
          action: "ARENA_NON_LETHAL",
          cancelled: false,
          match,
          deferredMutations: [...this.deferredMutations]
        };
      }
    }
    if (event.absorptionUnresolved === true) {
      const attackerId2 = event.damageSource.damagingEntityId;
      if (attackerId2 && attackerId2 !== hurtId) {
        this.applyCombatTag(hurtId, attackerId2, timestamp);
        this.applyCombatTag(attackerId2, hurtId, timestamp);
      }
      return { action: "WILDERNESS_STANDARD_HIT", cancelled: false };
    }
    const { currentValue: currentHp } = this.getPlayerHealth(hurtId);
    const isLethal = projectedHealthAfterHit(event, currentHp) <= 0;
    if (isLethal) {
      const streakState = this.getStreakState(hurtId);
      if (event.heldTotem === true) return { action: "WILDERNESS_STANDARD_HIT", cancelled: false, deferredMutations: [...this.deferredMutations] };
      if (event.phoenixAuthorized !== false && canTriggerPhoenix(streakState, false)) {
        const phoenixResult = processPhoenixLifeline(streakState, false);
        if (phoenixResult.triggered) {
          event.cancel = true;
          this.setStreakState(hurtId, phoenixResult.updatedState);
          const newHp2 = Math.min(this.getPlayerHealth(hurtId).effectiveMax, PHOENIX_HP_RESTORED);
          this.setPlayerHealth(hurtId, newHp2);
          this.enqueueDeferredMutation({
            type: "RESTORE_HEALTH_SATURATION",
            targetId: hurtId,
            hp: newHp2,
            timestamp
          });
          this.enqueueDeferredMutation({
            type: "APPLY_EFFECT",
            targetId: hurtId,
            effectName: "speed",
            durationTicks: Math.round(PHOENIX_SPEED_DURATION_SECONDS * 20),
            amplifier: PHOENIX_SPEED_LEVEL - 1,
            timestamp
          });
          this.enqueueDeferredMutation({
            type: "PLAY_SOUND",
            targetId: hurtId,
            soundName: PHOENIX_SOUND_CUE,
            timestamp
          });
          if (event.damageSource.damagingEntityId) {
            this.enqueueDeferredMutation({
              type: "APPLY_KNOCKBACK",
              targetId: event.damageSource.damagingEntityId,
              location: event.hurtLocation,
              knockbackStrength: PHOENIX_KNOCKBACK_BLOCKS,
              timestamp
            });
          }
          this.enqueueDeferredMutation({
            type: "BROADCAST_MESSAGE",
            message: formatPhoenixAnnouncement(streakState.displayName || hurtId),
            timestamp
          });
          return {
            action: "WILDERNESS_PHOENIX_INTERCEPTED",
            cancelled: true,
            phoenixResult,
            deferredMutations: [...this.deferredMutations]
          };
        }
      }
      const isPvp = Boolean(event.damageSource.damagingEntityId);
      const cause = isPvp ? "WILDERNESS_PVP_DEATH" : "WILDERNESS_PVE_DEATH";
      const streakReset = processStreakReset(streakState, cause);
      this.setStreakState(hurtId, streakReset.newState);
      this.clearCombatTag(hurtId);
      return {
        action: "WILDERNESS_LETHAL_HIT",
        cancelled: false,
        streakReset
      };
    }
    const newHp = Math.max(1, projectedHealthAfterHit(event, currentHp));
    this.setPlayerHealth(hurtId, newHp);
    const attackerId = event.damageSource.damagingEntityId;
    if (attackerId && attackerId !== hurtId) {
      this.applyCombatTag(hurtId, attackerId, timestamp);
      this.applyCombatTag(attackerId, hurtId, timestamp);
    }
    return {
      action: "WILDERNESS_STANDARD_HIT",
      cancelled: false
    };
  }
  // --------------------------------------------------------------------------
  // Melee Attack & Streak Powers Application
  // --------------------------------------------------------------------------
  handlePlayerMeleeAttack(event, timestamp = Date.now()) {
    const attackerZone = this.classifyZone(event.attackerLocation, event.dimension);
    const targetZone = this.classifyZone(event.targetLocation, event.dimension);
    if ((attackerZone === "PLAZA_SAFE" || targetZone === "PLAZA_SAFE") && !this.config.isBountyCombatAllowed?.(event.targetId, event.attackerId)) {
      return { allowed: false, inArena: false, hitEffects: evaluateMeleeHit(0, false, false), combatTagged: false };
    }
    if (attackerZone === "ARENA" || targetZone === "ARENA") {
      const match = this.getPlayerActiveMatch(event.attackerId);
      if (!match || match.state !== "ACTIVE") {
        return {
          allowed: false,
          inArena: true,
          hitEffects: evaluateMeleeHit(0, true, false),
          combatTagged: false
        };
      }
      const attackerAccount = this.resolveAccountId(event.attackerId);
      const targetAccount = this.resolveAccountId(event.targetId);
      const pAttacker = getParticipant(match, attackerAccount) ?? getParticipant(match, event.attackerId);
      const pTarget = getParticipant(match, targetAccount) ?? getParticipant(match, event.targetId);
      if (pAttacker && pTarget && pAttacker.team === pTarget.team) {
        return {
          allowed: false,
          inArena: true,
          hitEffects: evaluateMeleeHit(0, true, false),
          combatTagged: false
        };
      }
      const hitEffects2 = evaluateMeleeHit(this.getStreakState(event.attackerId).currentStreak, true, event.isJumpCrit);
      return {
        allowed: true,
        inArena: true,
        hitEffects: hitEffects2,
        combatTagged: false
      };
    }
    const attackerStreak = this.getStreakState(event.attackerId).currentStreak;
    const hitEffects = evaluateMeleeHit(attackerStreak, false, event.isJumpCrit);
    if (hitEffects.igniteEnemies && hitEffects.igniteDurationSeconds > 0) {
      this.env?.setOnFire(event.targetId, hitEffects.igniteDurationSeconds);
    }
    if (hitEffects.inflictSlowness && hitEffects.slownessDurationSeconds > 0) {
      const durationTicks = Math.round(hitEffects.slownessDurationSeconds * 20);
      this.env?.applyEffect(event.targetId, "slowness", durationTicks, hitEffects.slownessLevel - 1);
    }
    this.applyCombatTag(event.attackerId, event.targetId, timestamp);
    this.applyCombatTag(event.targetId, event.attackerId, timestamp);
    return {
      allowed: true,
      inArena: false,
      hitEffects,
      combatTagged: true
    };
  }
  // --------------------------------------------------------------------------
  // Simultaneous Knockout Handling
  // --------------------------------------------------------------------------
  handleConfirmedArenaDeath(playerId, tick, timestamp = Date.now()) {
    if (!this.config.arenaNativeDeaths) return false;
    const match = this.getPlayerActiveMatch(playerId);
    if (!match) return false;
    if (!Number.isSafeInteger(tick) || tick < 0) throw new CombatRuntimeError("INVALID_RESOLUTION_TICK", "Invalid native death tick");
    if (match.state !== "ACTIVE") return true;
    const participant = getParticipant(match, this.resolveAccountId(playerId)) ?? getParticipant(match, playerId);
    if (!participant || participant.isEliminated || participant.isDisconnected) return true;
    const key = `${match.matchId}:${tick}`;
    let pending = this.pendingArenaDeaths.get(key);
    if (!pending) {
      pending = { matchId: match.matchId, tick, timestamp, players: /* @__PURE__ */ new Set() };
      this.pendingArenaDeaths.set(key, pending);
    }
    pending.players.add(participant.playerId);
    this.eliminatedFighters.add(participant.playerId);
    this.eliminatedFighters.add(playerId);
    return true;
  }
  flushConfirmedArenaDeaths() {
    for (const [key, pending] of [...this.pendingArenaDeaths].sort((a, b) => a[1].tick - b[1].tick)) {
      const match = this.matches.get(pending.matchId);
      if (match?.state === "ACTIVE") {
        const players = [...pending.players].filter((id) => {
          const p = getParticipant(match, id);
          return p && !p.isEliminated && !p.isDisconnected;
        });
        if (players.length) {
          const updated = recordSimultaneousKnockout(match, players, pending.timestamp);
          this.matches.set(match.matchId, updated);
          if (updated.state === "GG") this.handleGGTransition(updated, pending.timestamp);
        }
      }
      this.pendingArenaDeaths.delete(key);
    }
  }
  pendingArenaResults() {
    return [...this.unacknowledgedArenaResults.values()];
  }
  acknowledgeArenaResult(matchId) {
    this.unacknowledgedArenaResults.delete(matchId);
  }
  handleSimultaneousKnockout(matchId, playerIds, timestamp = Date.now()) {
    const match = this.matches.get(matchId);
    if (!match) throw new CombatRuntimeError("MATCH_NOT_FOUND", `Match ${matchId} not registered`);
    const updated = recordSimultaneousKnockout(match, playerIds, timestamp);
    this.matches.set(matchId, updated);
    for (const pid of playerIds) {
      this.eliminatedFighters.add(pid);
      this.setPlayerHealth(pid, 20);
      this.enqueueDeferredMutation({
        type: "RESTORE_HEALTH_SATURATION",
        targetId: pid,
        hp: 20,
        saturation: 20,
        timestamp
      });
    }
    if (updated.state === "GG") {
      this.handleGGTransition(updated, timestamp);
    }
    return updated;
  }
  // --------------------------------------------------------------------------
  // Passive Buffs Management & Arena Suppression
  // --------------------------------------------------------------------------
  applyWildernessPassiveBuffs(playerId) {
    const streak = this.getStreakState(playerId).currentStreak;
    const powers = evaluateEffectivePowers(streak, false);
    if (powers.speedBuffLevel > 0) {
      this.env?.applyEffect(playerId, "speed", 600, powers.speedBuffLevel - 1);
    }
    if (powers.hasNightVision) {
      this.env?.applyEffect(playerId, "night_vision", 600, 0);
    }
  }
  suppressAllPerks(playerId) {
    this.env?.removeEffect(playerId, "speed");
    this.env?.removeEffect(playerId, "night_vision");
    this.env?.removeEffect(playerId, "slowness");
    this.env?.removeEffect(playerId, "absorption");
  }
  // --------------------------------------------------------------------------
  // Combat Tagging
  // --------------------------------------------------------------------------
  applyCombatTag(playerId, opponentId, timestamp = Date.now()) {
    const record = {
      playerId,
      opponentId,
      taggedAt: timestamp,
      expiresAt: timestamp + this.config.combatTagDurationMs
    };
    this.combatTags.set(playerId, record);
    return record;
  }
  isCombatTagged(playerId, timestamp = Date.now()) {
    let tag = this.combatTags.get(playerId);
    if (!tag) {
      const acc = this.resolveAccountId(playerId);
      if (acc && acc !== playerId) tag = this.combatTags.get(acc);
      if (!tag) {
        const ent = this.resolveEntityId(playerId);
        if (ent && ent !== playerId) tag = this.combatTags.get(ent);
      }
    }
    if (!tag) return false;
    return timestamp < tag.expiresAt;
  }
  getCombatTag(playerId, timestamp = Date.now()) {
    let tag = this.combatTags.get(playerId);
    if (!tag) {
      const acc = this.resolveAccountId(playerId);
      if (acc && acc !== playerId) tag = this.combatTags.get(acc);
      if (!tag) {
        const ent = this.resolveEntityId(playerId);
        if (ent && ent !== playerId) tag = this.combatTags.get(ent);
      }
    }
    if (!tag) return void 0;
    if (timestamp >= tag.expiresAt) {
      this.combatTags.delete(playerId);
      return void 0;
    }
    return tag;
  }
  clearCombatTag(playerId) {
    this.combatTags.delete(playerId);
  }
  // --------------------------------------------------------------------------
  // GG Transition & Settlement
  // --------------------------------------------------------------------------
  handleGGTransition(match, timestamp) {
    if (this.config.arenaNativeDeaths) this.unacknowledgedArenaResults.set(match.matchId, match);
    for (const p of match.participants) {
      if (p.isDisconnected) continue;
      if (this.config.arenaNativeDeaths) continue;
      this.setPlayerHealth(p.playerId, 20);
      this.enqueueDeferredMutation({
        type: "RESTORE_HEALTH_SATURATION",
        targetId: p.playerId,
        hp: 20,
        saturation: 20,
        timestamp
      });
      this.enqueueDeferredMutation({
        type: "RESTORE_ARMOR_DURABILITY",
        targetId: p.playerId,
        timestamp
      });
    }
    let announcement = `\xA76[COLOSSEUM] Match concluded! Outcome: ${match.outcome}. 6-second handshake celebration.`;
    if (match.outcome === "DRAW") {
      announcement = "\xA7e[COLOSSEUM] Match ended in a DRAW! Full refunds returned to all gladiators.";
    }
    this.enqueueDeferredMutation({
      type: "BROADCAST_MESSAGE",
      message: announcement,
      timestamp
    });
  }
  settleGGMatch(matchId, timestamp = Date.now()) {
    const match = this.matches.get(matchId);
    if (!match) throw new CombatRuntimeError("MATCH_NOT_FOUND", `Match ${matchId} not registered`);
    const settled = settleMatch(match, timestamp);
    this.matches.set(matchId, settled);
    for (const p of settled.participants) {
      if (!p.isDisconnected) {
        if (this.config.arenaNativeDeaths && p.isEliminated) continue;
        this.enqueueDeferredMutation({
          type: "TELEPORT",
          targetId: p.playerId,
          location: this.config.safePlazaSpawn,
          dimension: this.config.dimension,
          timestamp
        });
        this.setPlayerHealth(p.playerId, 20);
        this.enqueueDeferredMutation({
          type: "RESTORE_HEALTH_SATURATION",
          targetId: p.playerId,
          hp: 20,
          saturation: 20,
          timestamp
        });
        this.enqueueDeferredMutation({
          type: "RESTORE_ARMOR_DURABILITY",
          targetId: p.playerId,
          timestamp
        });
      }
    }
    this.cleanupMatch(matchId, timestamp);
    return settled;
  }
  cleanupMatch(matchId, _timestamp) {
    for (const participant of this.matches.get(matchId)?.participants ?? []) this.unavailableArenaPositions.delete(participant.playerId);
    const match = this.matches.get(matchId);
    if (!match) return;
    for (const p of match.participants) {
      this.playerToMatchId.delete(p.playerId);
      const entityId = this.resolveEntityId(p.playerId);
      if (entityId) this.playerToMatchId.delete(entityId);
      this.eliminatedFighters.delete(p.playerId);
      if (entityId) this.eliminatedFighters.delete(entityId);
      this.durabilitySnapshots.delete(p.playerId);
      if (entityId) this.durabilitySnapshots.delete(entityId);
    }
    this.matchGGTransitionTick.delete(matchId);
    this.recentKnockoutsByMatch.delete(matchId);
  }
  // --------------------------------------------------------------------------
  // Runtime Tick
  // --------------------------------------------------------------------------
  tick(timestamp = Date.now(), processEffects = true) {
    const timedOutMatches = [];
    const settledMatches = [];
    this.flushConfirmedArenaDeaths();
    const processedMutationsCount = processEffects ? this.processDeferredMutations() : 0;
    for (const [matchId, match] of this.matches.entries()) {
      if (match.state === "ACTIVE" && isMatchTimedOut(match, timestamp)) {
        const timedOut = checkTimeout(match, timestamp);
        this.matches.set(matchId, timedOut);
        timedOutMatches.push(timedOut);
        this.handleGGTransition(timedOut, timestamp);
      }
    }
    for (const [matchId, match] of this.matches.entries()) {
      if (match.state === "GG") {
        const ggStart = match.ggStartedAt ?? match.combatStartedAt ?? match.createdAt;
        if (timestamp - ggStart >= this.config.ggDurationMs) {
          const settled = this.settleGGMatch(matchId, timestamp);
          settledMatches.push(settled);
        }
      }
    }
    let expiredTagsCount = 0;
    for (const [playerId, tag] of this.combatTags.entries()) {
      if (timestamp >= tag.expiresAt) {
        this.combatTags.delete(playerId);
        expiredTagsCount++;
      }
    }
    return {
      timestamp,
      timedOutMatches,
      settledMatches,
      expiredTagsCount,
      processedMutationsCount
    };
  }
};

// server-addons/economy/src/gameplay/combat_log_native.ts
import { world, system, PlayerPermissionLevel } from "@minecraft/server";

// server-addons/economy/src/runtime/owned_combat_effects.ts
import { system as system2 } from "@minecraft/server";
var PROPERTY = "economy:combat_effect_leases";
var BOOT = `combat_${Date.now()}_${Math.random().toString(36).slice(2)}`;
var OwnedCombatEffects = class {
  constructor(player, boot, tick) {
    this.player = player;
    this.boot = boot;
    this.tick = tick;
  }
  read() {
    if (!this.player.isValid) throw Error("Combat effect owner is offline");
    const raw = this.player.getDynamicProperty(PROPERTY);
    if (raw === void 0) return [];
    if (typeof raw !== "string" || raw.length > 8e3) throw Error("Invalid combat effect ownership");
    const state = JSON.parse(raw);
    if (state.version !== 1 || !Array.isArray(state.leases) || state.leases.length > 8 || new Set(state.leases.map((v) => v.id)).size !== state.leases.length) throw Error("Invalid combat effect ownership");
    for (const lease of state.leases) {
      if (!["speed", "night_vision", "absorption", "slowness"].includes(lease.id) || !lease.boot || !["INTENT", "APPLIED"].includes(lease.status) || !Number.isSafeInteger(lease.expires) || !Number.isSafeInteger(lease.amplifier) || lease.amplifier < 0 || lease.amplifier > 255 || lease.baseline && (!Number.isSafeInteger(lease.baseline.expires) || !Number.isSafeInteger(lease.baseline.amplifier) || lease.baseline.amplifier < 0 || lease.baseline.amplifier > 255)) throw Error("Invalid combat effect lease");
    }
    return state.leases;
  }
  save(leases) {
    this.player.setDynamicProperty(PROPERTY, leases.length ? JSON.stringify({ version: 1, leases }) : void 0);
  }
  observation(id) {
    const value = this.player.getEffect(id);
    if (value && (!Number.isSafeInteger(value.amplifier) || !Number.isSafeInteger(value.duration) || value.duration < 0)) throw Error("Invalid native effect");
    return value;
  }
  owns(lease, current, now) {
    return lease.boot === this.boot && lease.status === "APPLIED" && !!current && current.amplifier === lease.amplifier && Math.abs(current.duration - Math.max(0, lease.expires - now)) <= 2;
  }
  apply(id, ticks, amplifier, refreshShield = false) {
    if (!["speed", "night_vision", "absorption", "slowness"].includes(id)) throw Error("Unsupported owned combat effect");
    if (!Number.isSafeInteger(ticks) || ticks <= 0 || ticks > 2e7 || !Number.isSafeInteger(amplifier) || amplifier < 0 || amplifier > 255) throw Error("Invalid requested combat effect");
    this.maintain();
    const now = this.tick(), leases = this.read(), old = leases.find((v) => v.id === id), current = this.observation(id);
    if (old && (old.boot !== this.boot || old.status !== "APPLIED")) throw Error("Combat effect ownership needs recovery");
    if (old && current?.amplifier === old.amplifier && !this.owns(old, current, now)) {
      old.status = "INTENT";
      this.save(leases);
      throw Error("Combat effect duration changed; ownership needs recovery");
    }
    if (current && (current.amplifier > amplifier || current.amplifier === amplifier && current.duration >= ticks && !refreshShield)) return;
    const baseline = old && this.owns(old, current, now) ? old.baseline : current ? { amplifier: current.amplifier, expires: now + current.duration } : void 0;
    const duration = Math.max(ticks, current?.amplifier === amplifier ? current.duration : 0);
    const lease = { id, boot: this.boot, status: "INTENT", amplifier, expires: now + duration, ...baseline ? { baseline } : {} };
    const next = leases.filter((v) => v.id !== id);
    next.push(lease);
    if (next.length > 8) throw Error("Combat effect lease capacity exceeded");
    this.save(next);
    if (refreshShield && id === "absorption" && current) {
      this.player.removeEffect(id);
      if (this.observation(id)) throw Error("Absorption reset not observed");
    }
    this.player.addEffect(id, duration, { amplifier, showParticles: true });
    const observed = this.observation(id);
    if (!observed || observed.amplifier !== amplifier || Math.abs(observed.duration - duration) > 2) throw Error("Combat effect write not observed");
    lease.status = "APPLIED";
    this.save(next);
  }
  suppress(id) {
    const leases = this.read(), lease = leases.find((v) => v.id === id);
    if (!lease) return;
    const current = this.observation(id), now = this.tick();
    if (lease.boot !== this.boot || lease.status !== "APPLIED") {
      if (current || lease.baseline) throw Error("Combat effect ownership needs recovery before arena admission");
      this.save(leases.filter((v) => v !== lease));
      return;
    }
    if (current && !this.owns(lease, current, now)) {
      if (current.amplifier === lease.amplifier) {
        lease.status = "INTENT";
        this.save(leases);
        throw Error("Combat effect duration changed; ownership needs recovery");
      }
      this.save(leases.filter((v) => v !== lease));
      return;
    }
    lease.status = "INTENT";
    this.save(leases);
    if (current) this.player.removeEffect(id);
    if (lease.baseline && lease.baseline.expires > now) {
      const duration = lease.baseline.expires - now;
      this.player.addEffect(id, duration, { amplifier: lease.baseline.amplifier, showParticles: true });
      const restored = this.observation(id);
      if (!restored || restored.amplifier !== lease.baseline.amplifier || Math.abs(restored.duration - duration) > 2) throw Error("External effect restoration not observed");
    }
    this.save(leases.filter((v) => v !== lease));
  }
  /** A confirmed native respawn starts a new life. Never resurrect old baselines. */
  forgetAfterDeath() {
    this.save([]);
  }
  maintain() {
    const now = this.tick();
    for (const lease of this.read()) {
      if (lease.boot !== this.boot || lease.status !== "APPLIED") continue;
      if (lease.expires <= now) this.suppress(lease.id);
    }
  }
};
var controllers = /* @__PURE__ */ new WeakMap();
function combatEffectsFor(player) {
  let controller = controllers.get(player);
  if (!controller) {
    controller = new OwnedCombatEffects(player, BOOT, () => system2.currentTick);
    controllers.set(player, controller);
  }
  return controller;
}

// server-addons/economy/src/gameplay/combat_integration.ts
import {
  world as world8,
  system as system7,
  EquipmentSlot as EquipmentSlot3
} from "@minecraft/server";

// server-addons/economy/src/runtime/civic_zones.ts
import { world as world2, system as system3, ScriptEventSource } from "@minecraft/server";
var CIVIC_KEY = "bedrock_econ:civic_zones_v1";
var PENDING_KEY = CIVIC_KEY + "_pending";

// server-addons/economy/src/runtime/combat_trophies.ts
import { ItemStack, EquipmentSlot } from "@minecraft/server";

// server-addons/economy/src/core/lottery_schedule.ts
var CST_OFFSET_MINUTES = -360;
var CDT_OFFSET_MINUTES = -300;
var CST_OFFSET_MS = CST_OFFSET_MINUTES * 6e4;
var CDT_OFFSET_MS = CDT_OFFSET_MINUTES * 6e4;

// server-addons/economy/src/core/bounty_engine.ts
var VALID_PLAYER_CONTRIBUTION_AMOUNTS = Object.freeze([10, 20, 30, 40, 50]);
var CANCELLATION_LOCK_DURATION_MS = 4 * 60 * 60 * 1e3;

// server-addons/economy/src/core/cow_runtime.mjs
var FOCUSED_OPTIMIZATIONS = { enabled: globalThis.__COW_FOCUSED_OPT__ === true };
var PERSISTENCE_CEILINGS = Object.freeze({
  MAX_SHARD_BYTES: 29999,
  METADATA_BYTE_CEILING: 29999,
  MAX_ACCOUNTS: 256,
  MAX_RECEIPTS_PER_ACCOUNT: 20,
  MAX_RECEIPT_BYTES: 1024,
  MAX_UNRESOLVED_LIFECYCLES: 1e3,
  MAX_OPERATIONS: 1e3,
  MAX_RECOVERIES: 1e3,
  MAX_STALLS: 20,
  BUFFER_SLOTS_PER_STALL: 162,
  MAX_JOB_SLOTS_PER_STALL: 54,
  TOTAL_BUFFER_SLOTS_CEILING: 3240,
  TOTAL_JOB_SLOTS_CEILING: 1080,
  LOTTERY_TICKETS_PER_ROUND: 1280,
  LOTTERY_MAX_TICKETS_PER_ACCOUNT: 5,
  LOTTERY_PROTECTED_CLAIMS_CEILING: 128,
  LOTTERY_HISTORY_CEILING: 50,
  PER_ACCOUNT_BYTES_LIMIT: 29999
});
var CATEGORY_DEFINITIONS = Object.freeze([
  { prefix: "econ_acc", field: "accounts", countField: "accountShardCount" },
  { prefix: "econ_stl", field: "stalls", countField: "stallShardCount" },
  { prefix: "econ_lot", field: "lots", countField: "lotShardCount" },
  { prefix: "econ_rec", field: "recoveries", countField: "recoveryShardCount" },
  { prefix: "econ_op", field: "operations", countField: "opShardCount" },
  { prefix: "econ_job", field: "jobs", countField: "jobShardCount" },
  { prefix: "econ_tpl", field: "templates", countField: "restockTemplateShardCount" },
  { prefix: "econ_sale", field: "sales", countField: "saleShardCount" },
  { prefix: "econ_ret", field: "returns", countField: "returnManifestShardCount" },
  { prefix: "econ_lottery", field: "lottery", countField: "lotteryShardCount" }
]);
var COW_CONSTANTS = Object.freeze({
  SCHEMA_VERSION: 3,
  LAYOUT_DISCRIMINATOR: "cow_v1",
  TARGET_PAGE_BYTES: 4096,
  MAX_PAGE_CEILING_BYTES: 16384,
  STRICT_PROPERTY_LIMIT_BYTES: 29999,
  MAX_SEGMENT_BYTES: 4096,
  NODE_FANOUT: 16,
  MAX_TREE_DEPTH: 4,
  MAX_RECEIPTS_RING: 20,
  TARGET_TX_P50_MS: 15,
  TARGET_TX_P95_MS: 25,
  TARGET_TX_MAX_MS: 50,
  TARGET_NOTIFICATION_P95_MS: 10
});
var PUBLICATION_OUTCOMES = Object.freeze({
  COMMITTED: "COMMITTED",
  PROVEN_NOT_PUBLISHED: "PROVEN_NOT_PUBLISHED",
  AMBIGUOUS: "AMBIGUOUS"
});
var TRANSACTION_PHASES = Object.freeze({
  INTENT: "INTENT",
  FINAL: "FINAL"
});
var CATEGORY_PREFIXES = Object.freeze([
  "econ_acc",
  "econ_stl",
  "econ_lot",
  "econ_rec",
  "econ_op",
  "econ_job",
  "econ_tpl",
  "econ_sale",
  "econ_ret",
  "econ_lottery",
  "econ_cfg",
  "econ_hold",
  "econ_auction"
]);
var COW_OPTIMIZATIONS = {
  factorA: false,
  // Segment memoization (segmentation.mjs)
  factorB: false,
  // Share gateway-owned immutable subtrees (gateway.mjs)
  factorC: false,
  // Verified boot page cache promotion (tree.mjs)
  factorD: false,
  // Canonical encoded node/entry reuse (tree.mjs)
  factorE: false
  // Revision-bound verified financial aggregates (gateway.mjs)
};
function setOptimizationMask(mask) {
  let num = 0;
  if (typeof mask === "string") {
    if (mask.length === 5) {
      num = parseInt(mask, 2);
    } else {
      num = parseInt(mask, 10);
    }
  } else if (typeof mask === "number") {
    num = mask;
  }
  COW_OPTIMIZATIONS.factorA = Boolean(num >> 4 & 1);
  COW_OPTIMIZATIONS.factorB = Boolean(num >> 3 & 1);
  COW_OPTIMIZATIONS.factorC = Boolean(num >> 2 & 1);
  COW_OPTIMIZATIONS.factorD = Boolean(num >> 1 & 1);
  COW_OPTIMIZATIONS.factorE = Boolean(num & 1);
}
var initialMask = typeof process !== "undefined" && process.env && process.env.COW_FACTOR_MASK || typeof globalThis !== "undefined" && globalThis.__COW_FACTOR_MASK__ || "00000";
setOptimizationMask(initialMask);
var ROOT_TOTAL_FIELDS = Object.freeze([
  "reserveDiamonds",
  "withdrawalBurnCoins",
  "marketTaxBurnCoins",
  "ticketBurnCoins",
  "otherFeeBurnCoins",
  "jobHeldCoins",
  "lotteryPotCoins",
  "lotteryReservedCoins",
  "lotteryClaimsCoins",
  "publicHeldCoins",
  "marketTaxSplitBit"
]);
var GATEWAY_IMMUTABLE_TAG = Symbol.for("COW_GATEWAY_IMMUTABLE");

// server-addons/economy/src/core/auction_calendar.ts
var item = (id, amount = 1, enchantments) => ({ typeId: `minecraft:${id}`, amount, ...enchantments ? { enchantments } : {} });
var CROWN_LOTS = Object.freeze([
  { day: 1, name: "Diamond Pickaxe", delivery: "ITEMS", items: [item("diamond_pickaxe", 1, { efficiency: 4, unbreaking: 3 })] },
  { day: 2, name: "Master Angler\u2019s Rod", delivery: "ITEMS", items: [item("fishing_rod", 1, { luck_of_the_sea: 3, lure: 3, unbreaking: 3, mending: 1 })] },
  { day: 3, name: "The Equestrian Pack", delivery: "ITEMS", items: [item("diamond_horse_armor"), item("saddle")] },
  { day: 4, name: "Private Vault", delivery: "ITEMS", items: [item("ender_chest", 2)] },
  { day: 5, name: "Sniper Bow", delivery: "ITEMS", items: [item("bow", 1, { power: 4, flame: 1, infinity: 1, unbreaking: 3 })] },
  { day: 6, name: "Enchanting Bundle", delivery: "BUNDLE", items: [item("bookshelf", 15), item("enchanting_table"), item("lapis_lazuli", 48)] },
  { day: 7, name: "Netherite Ingot", delivery: "ITEMS", items: [item("netherite_ingot")] },
  { day: 8, name: "Gold Reserve", delivery: "ITEMS", items: [item("gold_block", 8)] },
  { day: 9, name: "Fortune III Book", delivery: "ITEMS", items: [item("enchanted_book", 1, { fortune: 3 })] },
  { day: 10, name: "Feather Falling Boots", delivery: "ITEMS", items: [item("diamond_boots", 1, { feather_falling: 4, unbreaking: 3 })] },
  { day: 11, name: "Alchemist\u2019s Bundle", delivery: "BUNDLE", items: [item("brewing_stand"), item("blaze_powder", 8), item("nether_wart", 8), item("fermented_spider_eye", 8), item("gunpowder", 8), item("glass_bottle", 16)] },
  { day: 12, name: "Ender Cache", delivery: "ITEMS", items: [item("ender_pearl", 16), item("ender_pearl", 16)] },
  { day: 13, name: "Totem of Undying", delivery: "ITEMS", items: [item("totem_of_undying")] },
  { day: 14, name: "Curing Pack", delivery: "ITEMS", items: [item("golden_apple", 2), { typeId: "minecraft:splash_potion", amount: 1, potion: "weakness" }, { typeId: "minecraft:splash_potion", amount: 1, potion: "weakness" }] },
  { day: 15, name: "Automation Bundle", delivery: "BUNDLE", items: [item("hopper", 8), item("observer", 8), item("sticky_piston", 8), item("repeater", 8), item("comparator", 8), item("redstone_block", 8)] },
  { day: 16, name: "Silk Touch Book", delivery: "ITEMS", items: [item("enchanted_book", 1, { silk_touch: 1 })] },
  { day: 17, name: "Tidal Striker", delivery: "ITEMS", items: [item("trident", 1, { impaling: 4, loyalty: 3, unbreaking: 3 })] },
  { day: 18, name: "Loyal Guardian Pack", delivery: "ITEMS", items: [item("wolf_armor"), item("armadillo_scute", 32)] },
  { day: 19, name: "Mending Book", delivery: "ITEMS", items: [item("enchanted_book", 1, { mending: 1 })] },
  { day: 20, name: "Nether Highway", delivery: "ITEMS", items: [item("blue_ice", 64)] },
  { day: 21, name: "Deep Diver\u2019s Helmet", delivery: "ITEMS", items: [item("diamond_helmet", 1, { respiration: 3, aqua_affinity: 1, unbreaking: 3 })] },
  { day: 22, name: "Experience Reserve", delivery: "ITEMS", items: [item("experience_bottle", 64)] },
  { day: 23, name: "Enchanted Golden Apple", delivery: "ITEMS", items: [item("enchanted_golden_apple")] },
  { day: 24, name: "Champion\u2019s Blade", delivery: "ITEMS", items: [item("diamond_sword", 1, { sharpness: 5, looting: 3, unbreaking: 3, mending: 1 })] }
]);

// server-addons/economy/src/gameplay/financial_gameplay.ts
import { world as world6, system as system6, PlayerPermissionLevel as PlayerPermissionLevel3, ItemStack as ItemStack3, ItemLockMode } from "@minecraft/server";
import { ActionFormData as ActionFormData4, ModalFormData as ModalFormData3 } from "@minecraft/server-ui";

// server-addons/economy/src/core/treasury_policy.ts
var STARTING_TREASURY_DIAMONDS = 1280;
var STARTING_TREASURY_COINS = STARTING_TREASURY_DIAMONDS * 10;
var TREASURY_ALERT_INTERVAL_MS = 30 * 60 * 1e3;

// server-addons/economy/src/core/royal_treasury.ts
var VALID_COMMERCIAL_FEE_SOURCES = Object.freeze([
  "marketTax",
  "withdrawal",
  "stallOpening",
  "stallUpgrade",
  "requestUpgrade",
  "arenaFee",
  "bountyFee",
  "trackerLicense"
]);

// server-addons/economy/src/gameplay/treasury_alerts.ts
import { PlayerPermissionLevel as PlayerPermissionLevel2 } from "@minecraft/server";

// server-addons/economy/src/runtime/tracker_compass.ts
var ADRENALINE_COOLDOWN_MS = 120 * 1e3;
var EXECUTIONER_SENSE_PARTICLE_ID = "minecraft:redstone_ore_dust_particle";
var CARDINAL_DIRECTIONS = Object.freeze([
  "North",
  "North-East",
  "East",
  "South-East",
  "South",
  "South-West",
  "West",
  "North-West"
]);
function spawnExecutionerParticles(viewer, location) {
  if (!viewer || viewer.isValid !== true || typeof viewer.spawnParticle !== "function") return false;
  try {
    viewer.spawnParticle(EXECUTIONER_SENSE_PARTICLE_ID, location);
    return true;
  } catch {
    return false;
  }
}

// server-addons/economy/src/gameplay/wealth_hud.ts
import { ScriptEventSource as ScriptEventSource2, system as system5, world as world3 } from "@minecraft/server";

// server-addons/economy/src/runtime/hud_notice.ts
import { system as system4 } from "@minecraft/server";

// server-addons/economy/src/runtime/crown_items.ts
import {
  ItemStack as ItemStack2,
  EnchantmentTypes,
  Potions
} from "@minecraft/server";

// server-addons/economy/src/gameplay/crown_finance_adapter.ts
import { world as world4 } from "@minecraft/server";

// server-addons/economy/src/gameplay/bank_access.ts
import { EquipmentSlot as EquipmentSlot2 } from "@minecraft/server";

// server-addons/economy/src/gameplay/crown_auction_ui.ts
import { ActionFormData, MessageFormData, ModalFormData } from "@minecraft/server-ui";

// server-addons/economy/src/gameplay/combat_ui.ts
import {
  ActionFormData as ActionFormData3,
  ModalFormData as ModalFormData2,
  MessageFormData as MessageFormData2
} from "@minecraft/server-ui";

// server-addons/economy/src/gameplay/slayer_standings.ts
import { world as world5 } from "@minecraft/server";
import { ActionFormData as ActionFormData2 } from "@minecraft/server-ui";

// server-addons/economy/src/runtime/storage.ts
import { world as world7 } from "@minecraft/server";

// server-addons/economy/src/runtime/combat_recovery_store.ts
var DISALLOWED_FINANCIAL_KEYWORDS = Object.freeze([
  "bank",
  "treasury",
  "balance",
  "ledger",
  "coins",
  "money",
  "currency",
  "escrow",
  "payout",
  "wallet",
  "account",
  "deposit",
  "withdraw",
  "transfer",
  "financial",
  "monetary",
  "stake",
  "fee"
]);

// server-addons/economy/src/gameplay/combat_integration.ts
var EQUIPMENT_SLOT_MAPPING = Object.freeze([
  { index: 0, slot: EquipmentSlot3.Head ?? "Head" },
  { index: 1, slot: EquipmentSlot3.Chest ?? "Chest" },
  { index: 2, slot: EquipmentSlot3.Legs ?? "Legs" },
  { index: 3, slot: EquipmentSlot3.Feet ?? "Feet" },
  { index: 4, slot: EquipmentSlot3.Offhand ?? "Offhand" },
  { index: 5, slot: EquipmentSlot3.Mainhand ?? "Mainhand" }
]);
var UNCOMMISSIONED_ZONE_CONFIG = Object.freeze({
  dimension: "uncommissioned:none",
  plazaSafeBounds: Object.freeze({
    min: Object.freeze({ x: 0, y: -999, z: 0 }),
    max: Object.freeze({ x: -1, y: -999, z: -1 })
  }),
  arenaBounds: Object.freeze({
    min: Object.freeze({ x: 0, y: -999, z: 0 }),
    max: Object.freeze({ x: -1, y: -999, z: -1 })
  }),
  safePlazaSpawn: Object.freeze({ x: 0, y: -999, z: 0 }),
  arenaSpectatorSpawn: Object.freeze({ x: 0, y: -999, z: 0 }),
  combatTagDurationMs: 1e4,
  ggDurationMs: 6e3,
  maxMatchDurationMs: 3e5
});
var activePlatform;
var inPreHurtRestrictedPhase = false;
function findBedrockPlayer(playerId, customResolver) {
  if (customResolver) {
    const custom = customResolver(playerId);
    if (custom) return custom;
  }
  try {
    for (const p of world8.getAllPlayers()) {
      if (p.id === playerId || activePlatform && activePlatform.account(p) === playerId) return p;
    }
  } catch {
  }
  return void 0;
}
function createBedrockCombatEnvironmentPort(playerResolver) {
  const getPlayer = (playerId) => {
    return findBedrockPlayer(playerId, playerResolver);
  };
  return {
    isSafeArenaSpawn(location, dimension) {
      try {
        const dim = world8.getDimension(dimension), p = { x: Math.floor(location.x), y: Math.floor(location.y), z: Math.floor(location.z) };
        return dim.getBlock(p)?.isAir === true && dim.getBlock({ ...p, y: p.y + 1 })?.isAir === true && dim.getBlock({ ...p, y: p.y - 1 })?.isSolid === true;
      } catch {
        return false;
      }
    },
    getPlayerPosition(playerId) {
      const p = getPlayer(playerId);
      return p?.isValid ? { location: { ...p.location }, dimension: p.dimension.id } : void 0;
    },
    teleportPlayer(playerId, location, dimensionName) {
      if (inPreHurtRestrictedPhase) {
        throw new Error(`[CombatRuntime:Port] teleportPlayer rejected: cannot execute native writes during pre-hurt restricted phase`);
      }
      const p = getPlayer(playerId);
      if (!p || !p.isValid) throw new Error(`Player ${playerId} unavailable for teleport`);
      if (p && p.isValid) {
        try {
          const dim = dimensionName ? world8.getDimension(dimensionName) : p.dimension;
          p.teleport(location, { dimension: dim });
        } catch (err) {
          console.warn(`[CombatRuntime:Port] Teleport failed for ${playerId}: ${String(err)}`);
          throw err;
        }
      }
    },
    restoreHealthAndSaturation(playerId, health = 20, saturation = 20) {
      if (inPreHurtRestrictedPhase) {
        throw new Error(`[CombatRuntime:Port] restoreHealthAndSaturation rejected: cannot execute native writes during pre-hurt restricted phase`);
      }
      const p = getPlayer(playerId);
      if (!p || !p.isValid) {
        throw new Error(`[CombatRuntime:Port] restoreHealthAndSaturation failed: Player ${playerId} not found or invalid`);
      }
      const healthComp = p.getComponent("minecraft:health");
      if (!healthComp || typeof healthComp.setCurrentValue !== "function") {
        throw new Error(`[CombatRuntime:Port] Health component unavailable for player ${playerId}`);
      }
      const maxHp = typeof healthComp.effectiveMax === "number" ? healthComp.effectiveMax : 20;
      const clampedHp = Math.max(0, Math.min(maxHp, health));
      const healthOk = healthComp.setCurrentValue(clampedHp);
      if (healthOk === false) {
        throw new Error(`[CombatRuntime:Port] Health setCurrentValue returned false for player ${playerId}`);
      }
      try {
        const hungerComp = p.getComponent("minecraft:player.hunger") ?? p.getComponent("minecraft:hunger");
        if (hungerComp && typeof hungerComp.setCurrentValue === "function") {
          const maxHunger = typeof hungerComp.effectiveMax === "number" ? hungerComp.effectiveMax : 20;
          const clampedHunger = Math.max(0, Math.min(maxHunger, saturation));
          hungerComp.setCurrentValue(clampedHunger);
        }
        const satComp = p.getComponent("minecraft:player.saturation") ?? p.getComponent("minecraft:saturation");
        if (satComp && typeof satComp.setCurrentValue === "function") {
          const maxSat = typeof satComp.effectiveMax === "number" ? satComp.effectiveMax : 20;
          const clampedSat = Math.max(0, Math.min(maxSat, saturation));
          satComp.setCurrentValue(clampedSat);
        }
      } catch (err) {
        console.warn(`[CombatRuntime:Port] Saturation/hunger setter warning for ${playerId}: ${String(err)}`);
      }
    },
    applyEffect(playerId, effect, durationTicks, amplifier) {
      if (inPreHurtRestrictedPhase) {
        throw new Error(`[CombatRuntime:Port] applyEffect rejected: cannot execute native writes during pre-hurt restricted phase`);
      }
      const p = getPlayer(playerId);
      if (p && p.isValid) {
        try {
          combatEffectsFor(p).apply(effect, durationTicks, amplifier);
        } catch (err) {
          console.warn(`[CombatRuntime:Port] ApplyEffect failed for ${playerId}: ${String(err)}`);
          throw err;
        }
      }
    },
    removeEffect(playerId, effect) {
      if (inPreHurtRestrictedPhase) {
        throw new Error(`[CombatRuntime:Port] removeEffect rejected: cannot execute native writes during pre-hurt restricted phase`);
      }
      const p = getPlayer(playerId);
      if (p && p.isValid) {
        try {
          combatEffectsFor(p).suppress(effect);
        } catch (err) {
          console.warn(`[CombatRuntime:Port] RemoveEffect failed for ${playerId}: ${String(err)}`);
          throw err;
        }
      }
    },
    setOnFire(playerId, durationSeconds) {
      if (inPreHurtRestrictedPhase) {
        throw new Error(`[CombatRuntime:Port] setOnFire rejected: cannot execute native writes during pre-hurt restricted phase`);
      }
      const p = getPlayer(playerId);
      if (p && p.isValid) {
        try {
          p.setOnFire(durationSeconds);
        } catch (err) {
          console.warn(`[CombatRuntime:Port] SetOnFire failed for ${playerId}: ${String(err)}`);
          throw err;
        }
      }
    },
    applyKnockback(targetId, sourceLocation, blocks) {
      if (inPreHurtRestrictedPhase) {
        throw new Error(`[CombatRuntime:Port] applyKnockback rejected: cannot execute native writes during pre-hurt restricted phase`);
      }
      const p = getPlayer(targetId);
      if (p && p.isValid) {
        try {
          const dx = p.location.x - sourceLocation.x;
          const dz = p.location.z - sourceLocation.z;
          const mag = Math.sqrt(dx * dx + dz * dz) || 1;
          p.applyKnockback({ x: dx / mag * blocks, z: dz / mag * blocks }, 0.4);
        } catch (err) {
          console.warn(`[CombatRuntime:Port] ApplyKnockback failed for ${targetId}: ${String(err)}`);
          throw err;
        }
      }
    },
    broadcastMessage(message) {
      try {
        world8.sendMessage(message);
      } catch (err) {
        console.warn(`[CombatRuntime:Port] BroadcastMessage failed: ${String(err)}`);
      }
    },
    sendMessage(playerId, message) {
      const p = getPlayer(playerId);
      if (p && p.isValid) {
        try {
          p.sendMessage(message);
        } catch (err) {
          console.warn(`[CombatRuntime:Port] SendMessage failed for ${playerId}: ${String(err)}`);
        }
      }
    },
    playSound(playerId, sound) {
      const p = getPlayer(playerId);
      if (p && p.isValid) {
        try {
          p.playSound(sound);
        } catch (err) {
          console.warn(`[CombatRuntime:Port] PlaySound failed for ${playerId}: ${String(err)}`);
        }
      }
    },
    getPlayerHealth(playerId) {
      const p = getPlayer(playerId);
      if (!p || !p.isValid) {
        return void 0;
      }
      try {
        const comp = p.getComponent("minecraft:health");
        if (comp && typeof comp.currentValue === "number") {
          const effectiveMax = typeof comp.effectiveMax === "number" ? comp.effectiveMax : 20;
          return {
            currentValue: Math.max(0, Math.min(effectiveMax, comp.currentValue)),
            effectiveMax
          };
        }
      } catch {
        return void 0;
      }
      return void 0;
    },
    getArmorDurability(playerId) {
      const p = getPlayer(playerId);
      if (!p || !p.isValid) {
        return void 0;
      }
      try {
        const equippable = p.getComponent("minecraft:equippable");
        if (!equippable) {
          return void 0;
        }
        const pieces = [];
        for (const mapping of EQUIPMENT_SLOT_MAPPING) {
          const item2 = equippable.getEquipment(mapping.slot);
          if (item2) {
            const dur = item2.getComponent("minecraft:durability");
            pieces.push({
              slot: mapping.index,
              typeId: item2.typeId,
              damage: dur?.damage ?? 0
            });
          }
        }
        return { playerId, timestamp: Date.now(), pieces };
      } catch {
        return void 0;
      }
    },
    setArmorDurability(playerId, snapshot) {
      if (inPreHurtRestrictedPhase) {
        throw new Error(`[CombatRuntime:Port] setArmorDurability rejected: cannot execute native writes during pre-hurt restricted phase`);
      }
      if (!isValidArmorSnapshot(snapshot, playerId)) throw new Error("Invalid equipment restoration preimage");
      const p = getPlayer(playerId);
      if (!p || !p.isValid) {
        throw new Error(`[CombatRuntime:Port] setArmorDurability failed: Player ${playerId} not found or invalid`);
      }
      const equippable = p.getComponent("minecraft:equippable");
      if (!equippable) {
        throw new Error(`[CombatRuntime:Port] EntityEquippableComponent unavailable for player ${playerId}`);
      }
      const slotLookup = {};
      for (const mapping of EQUIPMENT_SLOT_MAPPING) {
        slotLookup[mapping.index] = mapping.slot;
      }
      for (const piece of snapshot.pieces) {
        const sdkSlot = slotLookup[piece.slot];
        if (!sdkSlot) {
          throw new Error(`[CombatRuntime:Port] Unsupported equipment slot index: ${piece.slot}`);
        }
        const currentItem = equippable.getEquipment(sdkSlot);
        if (!currentItem) {
          throw new Error(
            `[CombatRuntime:Port] Missing equipment in slot ${sdkSlot} (expected ${piece.typeId}) - broken item restoration unsupported`
          );
        }
        if (currentItem.typeId !== piece.typeId) {
          throw new Error(
            `[CombatRuntime:Port] Equipment identity mismatch in slot ${sdkSlot}: found ${currentItem.typeId}, expected ${piece.typeId}`
          );
        }
        const dur = currentItem.getComponent("minecraft:durability");
        if (dur) {
          dur.damage = piece.damage;
        }
        const setOk = equippable.setEquipment(sdkSlot, currentItem);
        if (setOk === false) {
          throw new Error(`[CombatRuntime:Port] setEquipment returned false for slot ${sdkSlot} on player ${playerId}`);
        }
        const readback = equippable.getEquipment(sdkSlot);
        if (!readback) {
          throw new Error(`[CombatRuntime:Port] Equipment readback failed: slot ${sdkSlot} is empty after writeback`);
        }
        if (readback.typeId !== piece.typeId) {
          throw new Error(
            `[CombatRuntime:Port] Equipment readback identity mismatch in slot ${sdkSlot}: expected ${piece.typeId}, got ${readback.typeId}`
          );
        }
        if (dur) {
          const readbackDur = readback.getComponent("minecraft:durability");
          if (!readbackDur || readbackDur.damage !== piece.damage) {
            throw new Error(
              `[CombatRuntime:Port] Equipment readback durability mismatch in slot ${sdkSlot}: expected damage ${piece.damage}, got ${readbackDur?.damage}`
            );
          }
        }
      }
    },
    isArenaCustodyQualified(_playerId) {
      return false;
    }
  };
}

// server-addons/economy/tools/bedrock/native_remaining_powers_probe.js
var wait = (ticks) => new Promise((resolve) => system8.runTimeout(resolve, ticks));
system8.run(async () => {
  const receipt = { probe: "native-remaining-powers-v1", status: "FAIL", cases: [], errors: [], portAndMeleeIntegrationOnly: true, clientRenderingQualified: false, privateParticleVisibilityQualified: false, installedPvpAuthorizationQualified: false, liveWorldModified: false };
  let a, b, active;
  const evidence = new MeleeEvidence();
  let runtime;
  const before = (event) => {
    if (event.hurtEntity.id !== b?.id || event.damageSource.damagingEntity?.id !== a?.id || !active) return;
    const state = { riding: !!a.getComponent("minecraft:riding")?.entityRidingOn, onGround: a.isOnGround, falling: a.isFalling, climbing: a.isClimbing, inWater: a.isInWater, flying: a.isFlying, gliding: a.isGliding, sprinting: a.isSprinting, velocityY: a.getVelocity().y, blindness: !!a.getEffect("blindness") };
    evidence.capture(a.id, b.id, event.damage, system8.currentTick, state);
    active.hits.push({ damage: event.damage, targetRawHealth: b.getComponent("minecraft:health").currentValue, cause: event.damageSource.cause, onGround: a.isOnGround, falling: a.isFalling, climbing: a.isClimbing, inWater: a.isInWater, flying: a.isFlying, gliding: a.isGliding, sprinting: a.isSprinting, velocityY: a.getVelocity().y, blindness: !!a.getEffect("blindness") });
  };
  const after = (event) => {
    if (event.hurtEntity.id !== b?.id || event.damageSource.damagingEntity?.id !== a?.id || !active) return;
    const critical = evidence.consume(a.id, b.id, event.damage, system8.currentTick);
    const result = runtime.handlePlayerMeleeAttack({ attackerId: a.id, targetId: b.id, attackerLocation: a.location, targetLocation: b.location, dimension: a.dimension.id, isJumpCrit: critical });
    active.criticalConsumed = critical;
    active.slownessApplied = result.hitEffects.inflictSlowness && b.getEffect("slowness")?.amplifier === 0;
    active.slownessDuration = b.getEffect("slowness")?.duration;
  };
  const melee = (event) => {
    if (event.damagingEntity.id === a?.id && event.hitEntity.id === b?.id && active) active.meleeEvents++;
  };
  try {
    const dimension = world9.getDimension("minecraft:overworld");
    await world9.tickingAreaManager.createTickingArea("melee_critical", { dimension, from: { x: 96, y: 64, z: 96 }, to: { x: 143, y: 100, z: 143 } });
    await wait(3);
    for (let x = 118; x <= 128; x++) for (let z = 118; z <= 124; z++) dimension.getBlock({ x, y: 79, z }).setType("minecraft:stone");
    a = gameTest.spawnSimulatedPlayer({ dimension, x: 120, y: 80, z: 120 }, "CriticalNativeA", GameMode.Survival);
    b = gameTest.spawnSimulatedPlayer({ dimension, x: 122, y: 80, z: 120 }, "CriticalNativeB", GameMode.Survival);
    await wait(3);
    a.getComponent("minecraft:equippable").setEquipment(EquipmentSlot4.Mainhand, new ItemStack4("minecraft:iron_sword", 1));
    runtime = new CombatRuntime(void 0, createBedrockCombatEnvironmentPort((id) => [a, b].find((player) => player.id === id)));
    runtime.setStreakState(a.id, { ...createInitialStreakState(a.id), currentStreak: 7 });
    world9.afterEvents.entityHurt.subscribe(after);
    world9.beforeEvents.entityHurt.subscribe(before);
    world9.afterEvents.entityHitEntity.subscribe(melee);
    for (const config of [{ id: "tier4_control", falling: false, streak: 4 }, { id: "tier5_flame", falling: false, streak: 5 }, { id: "tier7_critical_flame", falling: true, streak: 7 }]) {
      active = void 0;
      runtime.setStreakState(a.id, { ...createInitialStreakState(a.id), currentStreak: config.streak });
      b.extinguishFire();
      a.isSprinting = false;
      b.removeEffect("slowness");
      a.removeEffect("blindness");
      a.teleport({ x: 120, y: 80, z: 120 }, { dimension });
      b.teleport({ x: 122, y: 80, z: 120 }, { dimension });
      a.getComponent("minecraft:health").setCurrentValue(20);
      b.getComponent("minecraft:health").setCurrentValue(20);
      b.getComponent("minecraft:player.hunger").setCurrentValue(0);
      b.getComponent("minecraft:player.saturation").setCurrentValue(0);
      await wait(15);
      if (config.blind) a.addEffect("blindness", 200, { amplifier: 0, showParticles: false });
      if (config.falling) {
        a.teleport({ x: 120, y: 82, z: 120 }, { dimension });
        for (let tick = 0; tick < 10; tick++) {
          await wait(1);
          if (a.isFalling && a.getVelocity().y < 0) break;
        }
      }
      a.isSprinting = config.sprint === true;
      active = { id: config.id, hits: [], meleeEvents: 0, preAttack: { onGround: a.isOnGround, falling: a.isFalling, velocityY: a.getVelocity().y } };
      active.attackAccepted = a.attackEntity(b);
      await wait(2);
      active.healthAfter = b.getComponent("minecraft:health").currentValue;
      if (active.attackAccepted !== true || active.hits.length !== 1 || active.meleeEvents !== 1) throw Error("Native melee sample missing:" + JSON.stringify(active));
      if (active.slownessApplied && (active.slownessDuration < 29 || active.slownessDuration > 30)) throw Error("Native Thunderclap duration differs");
      if (active.criticalConsumed !== config.falling || active.slownessApplied !== config.falling) throw Error("Confirmed critical/slowness bridge mismatch:" + JSON.stringify(active));
      active.fireTicks = b.getComponent("minecraft:onfire")?.onFireTicksRemaining ?? 0;
      if (config.streak < 5) {
        if (active.fireTicks !== 0) throw Error("Control below tier5 ignited");
      } else {
        if (active.fireTicks <= 0 || active.fireTicks > 50) throw Error("Native Flame Strikes duration missing/outside2.5seconds");
        await wait(45);
        active.healthAfterBurn = b.getComponent("minecraft:health").currentValue;
        if (active.healthAfterBurn >= active.healthAfter) throw Error("Native ignition caused no actual burn damage");
      }
      receipt.cases.push(active);
    }
    receipt.privateParticleApiAccepted = spawnExecutionerParticles(a, b.location);
    if (!receipt.privateParticleApiAccepted) throw Error("Native private particle API rejected");
    receipt.status = "PASS";
  } catch (error) {
    receipt.errors.push(String(error));
  } finally {
    world9.afterEvents.entityHurt.unsubscribe(after);
    world9.beforeEvents.entityHurt.unsubscribe(before);
    world9.afterEvents.entityHitEntity.unsubscribe(melee);
    try {
      a?.disconnect();
      b?.disconnect();
    } catch {
    }
    console.warn("[ECONOMY_RECEIPT]" + JSON.stringify(receipt));
  }
});
