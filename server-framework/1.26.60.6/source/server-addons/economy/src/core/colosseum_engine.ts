/**
 * Colosseum Combat & Elo State Machine
 *
 * Pure TypeScript state machine, wager economics, and Glory Elo rating calculation
 * for Colosseum gladiatorial duels (1v1 and 2v2 modes).
 *
 * SPECIFICATION & ARCHITECTURAL GUARANTEES:
 * 1. Zero External Dependencies: Pure mathematical and state machine operations.
 *    No runtime dependencies on Minecraft BDS, native APIs, or disk persistence.
 * 2. Immutability & Deep Freeze: All returned objects and nested data are deeply frozen.
 *    No input mutations. Pure transitions (State + Event -> NextState).
 * 3. Wager Economics & Currency Conservation:
 *    - Modes: '1v1' and '2v2'. Stake tiers: 5, 10, 25 coins per player.
 *    - 1v1 Tier 5:  Pot 10,  House Fee 1,  Winner Payout 9
 *    - 1v1 Tier 10: Pot 20,  House Fee 2,  Winner Payout 18
 *    - 1v1 Tier 25: Pot 50,  House Fee 5,  Winner Payout 45
 *    - 2v2 Tier 5:  Pot 20,  House Fee 2,  Team Purse 18 (9 each for 2 winners, 18 for solo clutch)
 *    - 2v2 Tier 10: Pot 40,  House Fee 4,  Team Purse 36 (18 each for 2 winners, 36 for solo clutch)
 *    - 2v2 Tier 25: Pot 100, House Fee 10, Team Purse 90 (45 each for 2 winners, 90 for solo clutch)
 *    - Invariant: totalPot === houseFee + totalPayouts + totalRefunds across all settlements.
 * 4. 2v2 Disconnect & Solo Clutch:
 *    - A live departure forfeits winnings. A knockout before departure preserves the team share. Disconnected players receive no positive Elo.
 *    - A solo partner who wins 1v2 receives the FULL 90% team purse (18, 36, or 90 coins).
 *    - If the disconnected player's team loses, the disconnected player receives the normal losing
 *      Elo deduction with the 500 floor applied.
 *    - Solo clutcher receives normal +d Elo, not double.
 * 5. Draw Resolution:
 *    - Duration > 5 minutes (300,000 ms) or simultaneous opposing final knockouts -> DRAW.
 *    - 100% full refund of original stakes to all participants (including disconnected).
 *    - House fee = 0, burn = 0, lottery funding = 0, Elo delta = 0 for all players.
 * 6. Glory Elo Calculation:
 *    - Arena only; starting rating 1000, floor 500, K-factor 32.
 *    - Decisive match expectation Ew = 1 / (1 + 10^((Rl - Rw)/400)).
 *    - d = Math.round(32 * (1 - Ew)).
 *    - Winner rating += d.
 *    - Loser rating = Math.max(500, Loser - d).
 *    - For 2v2: Team rating is the exact arithmetic mean of the two players' ratings.
 *      d is computed using team expectations. Winning non-disconnected players get +d.
 *      Disconnected winning players get +0. Losing players get -d clamped at floor 500.
 *    - Equal 1000 gives 1016/984 (d=16). Equal 500 gives 516/500 (winner gets 16, loser floored at 500).
 * 7. State Machine Lifecycle:
 *    QUEUED -> STAGING -> ACTIVE -> GG -> SETTLED
 *    or (QUEUED | STAGING) -> CANCELLED
 */

// ============================================================================
// Authoritative Constants
// ============================================================================

export const STARTING_GLORY_ELO = 1000;
export const GLORY_ELO_FLOOR = 500;
export const GLORY_ELO_K_FACTOR = 32;

export const MAX_MATCH_DURATION_MS = 300_000; // 5 minutes
export const GG_DURATION_MS = 6_000;          // 6 seconds pit handshake / celebration
export const PROTECTED_COUNTDOWN_MS = 30_000;

export const VALID_MODES = Object.freeze(['1v1', '2v2'] as const);
export const VALID_STAKE_TIERS = Object.freeze([5, 10, 25] as const);

export const HOUSE_FEE_PERCENT = 10; // 10% house fee

// ============================================================================
// Types & Domain Models
// ============================================================================

export type ColosseumMode = (typeof VALID_MODES)[number];
export type StakeTier = (typeof VALID_STAKE_TIERS)[number];
export type ArenaKind='RANKED'|'CASUAL'|'FFA';
export type ArenaFormat=ColosseumMode|'ffa';

export type ColosseumMatchState =
  | 'QUEUED'
  | 'STAGING'
  | 'ACTIVE'
  | 'GG'
  | 'SETTLED'
  | 'CANCELLED';

export type MatchTeam = 'team_a' | 'team_b' | `ffa_${number}`;
export type MatchOutcome = MatchTeam | 'DRAW';

export interface ColosseumParticipant {
  readonly playerId: string;
  readonly team: MatchTeam;
  readonly initialRating: number;
  readonly isEliminated: boolean;
  readonly isDisconnected: boolean;
  readonly isWithdrawn?:boolean;
  readonly withdrawnAt?:number;
  readonly eliminatedAt?: number;
  readonly disconnectedAt?: number;
  readonly disconnectedWhileAlive?: boolean;
}

export interface WagerEconomics {
  readonly mode: ColosseumMode;
  readonly stakeTier: StakeTier;
  readonly totalPlayers: number;
  readonly totalPot: number;
  readonly houseFee: number;
  readonly netPurse: number;
  readonly normalPerWinnerPayout: number;
  readonly soloClutchPayout: number;
}

export interface PlayerSettlement {
  readonly playerId: string;
  readonly team: MatchTeam;
  readonly initialStake: number;
  readonly payout: number;        // Coins paid out from purse
  readonly refund: number;        // Coins refunded from stake (for DRAW or CANCELLED)
  readonly netCoinChange: number; // (payout + refund) - initialStake
  readonly initialRating: number;
  readonly newRating: number;
  readonly ratingDelta: number;
  readonly isDisconnected: boolean;
  readonly isEliminated: boolean;
}

export interface ColosseumSettlement {
  readonly matchId: string;
  readonly mode: ArenaFormat;
  readonly stakeTier: StakeTier|null;
  readonly kind?:ArenaKind;
  readonly outcome: MatchOutcome;
  readonly totalPot: number;
  readonly houseFee: number;
  readonly totalPayouts: number;
  readonly totalRefunds: number;
  readonly playerSettlements: readonly PlayerSettlement[];
  readonly settledAt: number;
}

interface SharedColosseumMatch {
  readonly matchId: string;
  readonly state: ColosseumMatchState;
  readonly participants: readonly ColosseumParticipant[];
  readonly createdAt: number;
  readonly stagingStartedAt?: number;
  readonly combatStartedAt?: number;
  readonly admissionClosesAt?:number;
  /** Group Ready and the protected pit countdown are separate clocks. */
  readonly readyProtocol?:1;
  readonly protectedCountdownStartedAt?:number;
  readonly publicLobbyGeneration?:number;
  readonly ggStartedAt?: number;
  readonly settledAt?: number;
  readonly cancelledAt?: number;
  readonly cancelReason?: string;
  readonly outcome?: MatchOutcome;
  readonly settlement?: ColosseumSettlement;
}
/** Omitted kind is the existing persisted ranked contract. Practice never
 * smuggles zero into a paid stake tier or inherits rated settlement. */
export type ColosseumMatch=SharedColosseumMatch&(
  {readonly kind?:'RANKED';readonly mode:ColosseumMode;readonly stakeTier:StakeTier}|
  {readonly kind:'CASUAL';readonly mode:ColosseumMode;readonly stakeTier:null}|
  {readonly kind:'FFA';readonly mode:'ffa';readonly stakeTier:null});
export function isRankedMatch(match:ColosseumMatch):match is ColosseumMatch&{readonly kind?:'RANKED';readonly mode:ColosseumMode;readonly stakeTier:StakeTier}{return match.kind===undefined||match.kind==='RANKED';}

export interface CreateParticipantParam {
  readonly playerId: string;
  readonly team: MatchTeam;
  readonly initialRating?: number;
}

interface SharedCreateMatchParams {
  readonly matchId: string;
  readonly participants: readonly CreateParticipantParam[];
  readonly createdAt?: number;
  readonly readyProtocol?:1;
}
export type CreateMatchParams=SharedCreateMatchParams&(
  {readonly kind?:'RANKED';readonly mode:ColosseumMode;readonly stakeTier:StakeTier}|
  {readonly kind:'CASUAL';readonly mode:ColosseumMode;readonly stakeTier:null}|
  {readonly kind:'FFA';readonly mode:'ffa';readonly stakeTier:null});

// ============================================================================
// Error Hierarchy
// ============================================================================

export class ColosseumEngineError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(`[ColosseumEngine:${code}] ${message}`);
    this.name = 'ColosseumEngineError';
    this.code = code;
  }
}

// ============================================================================
// Immutability Helpers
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
// Validators & Economics Functions
// ============================================================================

export function isValidMode(mode: unknown): mode is ColosseumMode {
  return typeof mode === 'string' && (VALID_MODES as readonly string[]).includes(mode);
}

export function isValidStakeTier(tier: unknown): tier is StakeTier {
  return typeof tier === 'number' && (VALID_STAKE_TIERS as readonly number[]).includes(tier);
}

export function assertValidRating(rating: unknown): number {
  if (typeof rating !== 'number' || !Number.isSafeInteger(rating) || rating < GLORY_ELO_FLOOR) {
    throw new ColosseumEngineError(
      'INVALID_RATING',
      `Rating must be an integer >= ${GLORY_ELO_FLOOR}, received: ${String(rating)}`
    );
  }
  return rating;
}

/**
 * Derives the exact wager economics and fee breakdown for a given mode and stake tier.
 */
export function getWagerEconomics(mode: ColosseumMode, stakeTier: StakeTier): WagerEconomics {
  if (!isValidMode(mode)) {
    throw new ColosseumEngineError('INVALID_ARGUMENT', `Unsupported mode: ${String(mode)}`);
  }
  if (!isValidStakeTier(stakeTier)) {
    throw new ColosseumEngineError('INVALID_ARGUMENT', `Unsupported stake tier: ${String(stakeTier)}`);
  }

  const totalPlayers = mode === '1v1' ? 2 : 4;
  const totalPot = stakeTier * totalPlayers;
  // House fee is 10% of total pot (1 for 10, 2 for 20, 4 for 40, 5 for 50, 10 for 100)
  const houseFee = Math.floor((totalPot * HOUSE_FEE_PERCENT) / 100);
  const netPurse = totalPot - houseFee;

  let normalPerWinnerPayout: number;
  let soloClutchPayout: number;

  if (mode === '1v1') {
    normalPerWinnerPayout = netPurse;
    soloClutchPayout = netPurse;
  } else {
    // 2v2: normal win splits 50/50 between 2 teammates; solo clutch takes the full 90% purse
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
    soloClutchPayout,
  });
}

// ============================================================================
// Glory Elo Rating Math
// ============================================================================

/**
 * Decisive match expected probability for winner:
 * Ew = 1 / (1 + 10^((Rl - Rw)/400))
 */
export function calculateExpectedWinProbability(playerOrTeamRating: number, opponentOrTeamRating: number): number {
  const diff = (opponentOrTeamRating - playerOrTeamRating) / 400;
  return 1 / (1 + Math.pow(10, diff));
}

/**
 * Computes standard decisive Elo change delta:
 * d = Math.round(32 * (1 - Ew))
 */
export function calculateDecisiveEloDelta(winnerRating: number, loserRating: number): number {
  const ew = calculateExpectedWinProbability(winnerRating, loserRating);
  return Math.round(GLORY_ELO_K_FACTOR * (1 - ew));
}

/**
 * Calculates the exact arithmetic mean of team participant ratings.
 */
export function calculateTeamAverageRating(ratings: readonly number[]): number {
  if (ratings.length === 0) {
    throw new ColosseumEngineError('INVALID_ARGUMENT', 'Cannot calculate team average of empty ratings array');
  }
  const sum = ratings.reduce((acc, r) => acc + r, 0);
  return sum / ratings.length;
}

// ============================================================================
// State Machine Operations
// ============================================================================

/**
 * Creates a new Colosseum match in the QUEUED state.
 */
export function createMatch(params: CreateMatchParams): ColosseumMatch {
  if (!params.matchId || typeof params.matchId !== 'string' || params.matchId.trim() === '') {
    throw new ColosseumEngineError('INVALID_ARGUMENT', 'matchId must be a non-empty string');
  }
  const kind=params.kind??'RANKED',ffa=kind==='FFA';
  if (!['RANKED','CASUAL','FFA'].includes(kind)||(!ffa&&!isValidMode(params.mode))||(ffa&&params.mode!=='ffa')) {
    throw new ColosseumEngineError('INVALID_ARGUMENT', `Unsupported match mode: ${String(params.mode)}`);
  }
  if (kind==='RANKED'?!isValidStakeTier(params.stakeTier):params.stakeTier!==null) {
    throw new ColosseumEngineError('INVALID_ARGUMENT', `Unsupported stake tier: ${String(params.stakeTier)}`);
  }
  if (!Array.isArray(params.participants)) {
    throw new ColosseumEngineError('INVALID_ARGUMENT', 'participants must be an array');
  }

  const expectedCount = params.mode === '1v1' ? 2 : 4;
  if (ffa?(params.participants.length<2||params.participants.length>8):params.participants.length !== expectedCount) {
    throw new ColosseumEngineError(
      'INVALID_PARTICIPANT_COUNT',
      `Mode ${params.mode} requires exactly ${expectedCount} participants, received: ${params.participants.length}`
    );
  }

  const seenPlayerIds = new Set<string>();
  let teamACount = 0;
  let teamBCount = 0;

  const normalizedParticipants: ColosseumParticipant[] = [];

  for (const p of params.participants) {
    if (!p.playerId || typeof p.playerId !== 'string' || p.playerId.trim() === '') {
      throw new ColosseumEngineError('INVALID_ARGUMENT', 'Participant playerId must be a non-empty string');
    }
    const cleanId = p.playerId.trim();
    if (seenPlayerIds.has(cleanId)) {
      throw new ColosseumEngineError('DUPLICATE_PLAYER_ID', `Duplicate participant: ${cleanId}`);
    }
    seenPlayerIds.add(cleanId);

    if (ffa?p.team!==`ffa_${normalizedParticipants.length}`:p.team !== 'team_a' && p.team !== 'team_b') {
      throw new ColosseumEngineError('INVALID_ARGUMENT', `Invalid team: ${String(p.team)} for player ${cleanId}`);
    }
    if (p.team === 'team_a') teamACount++;
    if (p.team === 'team_b') teamBCount++;

    const initialRating = p.initialRating !== undefined
      ? assertValidRating(p.initialRating)
      : STARTING_GLORY_ELO;

    normalizedParticipants.push({
      playerId: cleanId,
      team: p.team,
      initialRating,
      isEliminated: false,
      isDisconnected: false,
    });
  }

  const expectedPerTeam = params.mode === '1v1' ? 1 : 2;
  if (ffa?new Set(normalizedParticipants.map(p=>p.team)).size!==normalizedParticipants.length:teamACount !== expectedPerTeam || teamBCount !== expectedPerTeam) {
    throw new ColosseumEngineError(
      'INVALID_PARTICIPANT_COUNT',
      `Mode ${params.mode} requires exactly ${expectedPerTeam} participant(s) per team. Team A: ${teamACount}, Team B: ${teamBCount}`
    );
  }

  const createdAt = params.createdAt ?? Date.now();
  if (typeof createdAt !== 'number' || !Number.isFinite(createdAt) || createdAt < 0) {
    throw new ColosseumEngineError('INVALID_ARGUMENT', `Invalid createdAt timestamp: ${String(createdAt)}`);
  }
  if(params.readyProtocol!==undefined&&params.readyProtocol!==1)throw new ColosseumEngineError('INVALID_ARGUMENT','Unknown Ready protocol');
  if((ffa||params.readyProtocol===1)&&!Number.isSafeInteger(createdAt+PROTECTED_COUNTDOWN_MS))throw new ColosseumEngineError('INVALID_ARGUMENT','Invalid arena countdown time');

  return deepFreeze({
    matchId: params.matchId.trim(),
    mode: params.mode,
    stakeTier: params.stakeTier,
    ...(params.kind?{kind:params.kind}:{}),
    ...(params.readyProtocol===1?{readyProtocol:1 as const}:ffa?{admissionClosesAt:createdAt+PROTECTED_COUNTDOWN_MS}:{}),
    state: 'QUEUED',
    participants: normalizedParticipants,
    createdAt,
  }) as ColosseumMatch;
}

/** Consent/account authority belongs to the shared arena service. FFA admits
 * only during its original30second countdown, never by proximity or re-entry. */
export function addFfaParticipant(match:ColosseumMatch,input:{playerId:string;initialRating?:number},now:number):ColosseumMatch {
  if(match.readyProtocol===1||match.kind!=='FFA'||!['QUEUED','STAGING'].includes(match.state)||!Number.isSafeInteger(now)||now<match.createdAt||
    match.admissionClosesAt!==match.createdAt+PROTECTED_COUNTDOWN_MS||now>=match.admissionClosesAt)throw new ColosseumEngineError('ADMISSION_CLOSED','FFA admission is closed');
  if(match.participants.length>=8||!input.playerId||match.participants.some(p=>p.playerId===input.playerId))throw new ColosseumEngineError('ADMISSION_CLOSED','FFA is full or this player already belongs to the round');
  const rating=assertValidRating(input.initialRating??STARTING_GLORY_ELO),team=`ffa_${match.participants.length}` as MatchTeam;
  return deepFreeze({...match,participants:[...match.participants,{playerId:input.playerId,team,initialRating:rating,isEliminated:false,isDisconnected:false}]});
}

function verifyCompleteReadyRoster(match:ColosseumMatch):void {
  const roster=match.participants;
  const validCount=match.kind==='FFA'?roster.length>=2&&roster.length<=8:roster.length===(match.mode==='1v1'?2:4);
  if(!validCount||new Set(roster.map(p=>p.playerId)).size!==roster.length||
    roster.some(p=>p.isEliminated||p.isDisconnected||p.isWithdrawn)) {
    throw new ColosseumEngineError('ADMISSION_NOT_READY','The entire selected roster is required before combat');
  }
}

/** Records the protection clock only after the caller verifies group staging and native activation. */
export function beginProtectedCountdown(match:ColosseumMatch,timestamp:number):ColosseumMatch {
  if(match.readyProtocol!==1||match.state!=='STAGING'||match.stagingStartedAt===undefined||
    !Number.isSafeInteger(timestamp)||!Number.isSafeInteger(timestamp+PROTECTED_COUNTDOWN_MS)||
    timestamp<match.stagingStartedAt) {
    throw new ColosseumEngineError('ADMISSION_NOT_READY','The arena cannot begin a protected countdown');
  }
  verifyCompleteReadyRoster(match);
  if(match.protectedCountdownStartedAt!==undefined) {
    if(match.protectedCountdownStartedAt===timestamp)return match;
    throw new ColosseumEngineError('ADMISSION_NOT_READY','The protected countdown has already started');
  }
  return deepFreeze({...match,protectedCountdownStartedAt:timestamp});
}

/**
 * Transitions a match from QUEUED to STAGING.
 */
export function startStaging(match: ColosseumMatch, timestamp: number): ColosseumMatch {
  if (match.state !== 'QUEUED') {
    throw new ColosseumEngineError(
      'INVALID_STATE_TRANSITION',
      `Cannot start staging from state '${match.state}'. Expected 'QUEUED'.`
    );
  }
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp < match.createdAt) {
    throw new ColosseumEngineError('INVALID_ARGUMENT', `Invalid staging timestamp: ${String(timestamp)}`);
  }

  if(match.readyProtocol===1)verifyCompleteReadyRoster(match);
  return deepFreeze({
    ...match,
    state: 'STAGING',
    stagingStartedAt: timestamp,
  });
}

/**
 * Transitions a match from STAGING to ACTIVE.
 */
export function startCombat(match: ColosseumMatch, timestamp: number): ColosseumMatch {
  if (match.state !== 'STAGING') {
    throw new ColosseumEngineError(
      'INVALID_STATE_TRANSITION',
      `Cannot start combat from state '${match.state}'. Expected 'STAGING'.`
    );
  }
  const minTime = match.stagingStartedAt ?? match.createdAt;
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp < minTime) {
    throw new ColosseumEngineError('INVALID_ARGUMENT', `Invalid combat timestamp: ${String(timestamp)}`);
  }
  if(match.readyProtocol===1) {
    verifyCompleteReadyRoster(match);
    const began=match.protectedCountdownStartedAt;
    if(began===undefined||!Number.isSafeInteger(began+PROTECTED_COUNTDOWN_MS)||began<minTime||
      timestamp<began+PROTECTED_COUNTDOWN_MS) {
      throw new ColosseumEngineError('ADMISSION_NOT_READY','The full protected countdown must finish before combat');
    }
  }else if(match.kind==='FFA'&&(match.admissionClosesAt!==match.createdAt+PROTECTED_COUNTDOWN_MS||
    timestamp<match.admissionClosesAt||match.participants.filter(p=>!p.isEliminated&&!p.isDisconnected).length<2)) {
    throw new ColosseumEngineError('ADMISSION_NOT_READY','FFA requires its complete 30-second countdown and at least two active fighters');
  }

  return deepFreeze({
    ...match,
    state: 'ACTIVE',
    combatStartedAt: timestamp,
  });
}

/** Supported casual exit. It never requests a native death; transport follows
 * after this inactive state is durably published by the arena owner. */
export function recordWithdrawal(match:ColosseumMatch,playerId:string,timestamp:number):ColosseumMatch {
  if(isRankedMatch(match)||!['QUEUED','STAGING','ACTIVE'].includes(match.state)||
    (match.readyProtocol===1&&match.state!=='ACTIVE')||!Number.isSafeInteger(timestamp)||
    timestamp<(match.combatStartedAt??match.stagingStartedAt??match.createdAt)) {
    throw new ColosseumEngineError('INVALID_STATE_TRANSITION','Casual withdrawal is unavailable');
  }
  const target=match.participants.find(p=>p.playerId===playerId);
  if(!target||target.isEliminated||target.isDisconnected||target.isWithdrawn)throw new ColosseumEngineError('PLAYER_NOT_FOUND','Participant is already inactive or not admitted');
  const participants=match.participants.map(p=>p.playerId===playerId?{...p,isEliminated:true,isWithdrawn:true,eliminatedAt:timestamp,withdrawnAt:timestamp}:p);
  if(match.kind==='FFA'&&match.state!=='ACTIVE')return deepFreeze({...match,participants});
  return evaluateCombatOutcome(match,participants,timestamp);
}

/**
 * Records a single fighter knockout in ACTIVE state.
 * If all fighters of a team are eliminated, transitions match to GG.
 * If opposing final fighters are knocked out at once (e.g. mutual KO), outcome is DRAW.
 */
export function recordKnockout(match: ColosseumMatch, playerId: string, timestamp: number): ColosseumMatch {
  if (match.state !== 'ACTIVE') {
    throw new ColosseumEngineError(
      'INVALID_STATE_TRANSITION',
      `Cannot record knockout in state '${match.state}'. Expected 'ACTIVE'.`
    );
  }

  const pIndex = match.participants.findIndex(p => p.playerId === playerId);
  if (pIndex === -1) {
    throw new ColosseumEngineError('PLAYER_NOT_FOUND', `Player ${playerId} is not in match ${match.matchId}`);
  }

  const target = match.participants[pIndex];
  if (target.isDisconnected) {
    throw new ColosseumEngineError('PLAYER_ALREADY_DISCONNECTED', `Player ${playerId} is already disconnected`);
  }
  if (target.isEliminated) {
    throw new ColosseumEngineError('PLAYER_ALREADY_ELIMINATED', `Player ${playerId} is already eliminated`);
  }

  const updatedParticipants = match.participants.map((p, idx) => {
    if (idx === pIndex) {
      return {
        ...p,
        isEliminated: true,
        eliminatedAt: timestamp,
      };
    }
    return p;
  });

  return evaluateCombatOutcome(match, updatedParticipants, timestamp);
}

/**
 * Records simultaneous knockouts (e.g. mutual final blow or dual splash damage).
 */
export function recordSimultaneousKnockout(
  match: ColosseumMatch,
  playerIds: readonly string[],
  timestamp: number
): ColosseumMatch {
  if (match.state !== 'ACTIVE') {
    throw new ColosseumEngineError(
      'INVALID_STATE_TRANSITION',
      `Cannot record simultaneous knockout in state '${match.state}'. Expected 'ACTIVE'.`
    );
  }
  if (!Array.isArray(playerIds) || playerIds.length === 0) {
    throw new ColosseumEngineError('INVALID_ARGUMENT', 'playerIds must be a non-empty array');
  }

  const targetSet = new Set(playerIds);
  for (const pid of targetSet) {
    const p = match.participants.find(part => part.playerId === pid);
    if (!p) {
      throw new ColosseumEngineError('PLAYER_NOT_FOUND', `Player ${pid} is not in match ${match.matchId}`);
    }
    if (p.isDisconnected) {
      throw new ColosseumEngineError('PLAYER_ALREADY_DISCONNECTED', `Player ${pid} is already disconnected`);
    }
    if (p.isEliminated) {
      throw new ColosseumEngineError('PLAYER_ALREADY_ELIMINATED', `Player ${pid} is already eliminated`);
    }
  }

  const updatedParticipants = match.participants.map(p => {
    if (targetSet.has(p.playerId)) {
      return {
        ...p,
        isEliminated: true,
        eliminatedAt: timestamp,
      };
    }
    return p;
  });

  return evaluateCombatOutcome(match, updatedParticipants, timestamp);
}

/**
 * Records a participant disconnect in ACTIVE state.
 * Disconnected participant is marked eliminated, cannot rejoin, and forfeits coin winnings and positive Elo.
 */
export function recordDisconnect(match: ColosseumMatch, playerId: string, timestamp: number, confirmedKnockoutAt?: number): ColosseumMatch {
  if (match.state !== 'ACTIVE') {
    throw new ColosseumEngineError(
      'INVALID_STATE_TRANSITION',
      `Cannot record disconnect in state '${match.state}'. Expected 'ACTIVE'.`
    );
  }

  const pIndex = match.participants.findIndex(p => p.playerId === playerId);
  if (pIndex === -1) {
    throw new ColosseumEngineError('PLAYER_NOT_FOUND', `Player ${playerId} is not in match ${match.matchId}`);
  }

  const target = match.participants[pIndex];
  if (target.isDisconnected) {
    throw new ColosseumEngineError('PLAYER_ALREADY_DISCONNECTED', `Player ${playerId} is already disconnected`);
  }

  const updatedParticipants = match.participants.map((p, idx) => {
    if (idx === pIndex) {
      return {
        ...p,
        isDisconnected: true,
        isEliminated: true,
        disconnectedAt: timestamp,
        disconnectedWhileAlive: !p.isEliminated && confirmedKnockoutAt === undefined,
        eliminatedAt: p.eliminatedAt ?? confirmedKnockoutAt ?? timestamp,
      };
    }
    return p;
  });

  return evaluateCombatOutcome(match, updatedParticipants, timestamp);
}

/**
 * Internal helper to evaluate remaining active combatants and transition to GG if match has resolved.
 */
function evaluateCombatOutcome(
  match: ColosseumMatch,
  updatedParticipants: readonly ColosseumParticipant[],
  timestamp: number
): ColosseumMatch {
  if(match.kind==='FFA'){
    const alive=updatedParticipants.filter(p=>!p.isEliminated&&!p.isDisconnected);
    return deepFreeze({...match,participants:updatedParticipants,...(alive.length<=1?{state:'GG' as const,outcome:alive.length===1?alive[0].team:'DRAW' as const,ggStartedAt:timestamp}:{})});
  }
  const teamAActive = updatedParticipants.filter(p => p.team === 'team_a' && !p.isEliminated && !p.isDisconnected);
  const teamBActive = updatedParticipants.filter(p => p.team === 'team_b' && !p.isEliminated && !p.isDisconnected);

  if (teamAActive.length === 0 && teamBActive.length === 0) {
    // Simultaneous final knockouts / mutual elimination -> DRAW
    return deepFreeze({
      ...match,
      participants: updatedParticipants,
      state: 'GG',
      outcome: 'DRAW',
      ggStartedAt: timestamp,
    });
  }

  if (teamAActive.length === 0 && teamBActive.length > 0) {
    // Team B wins
    return deepFreeze({
      ...match,
      participants: updatedParticipants,
      state: 'GG',
      outcome: 'team_b',
      ggStartedAt: timestamp,
    });
  }

  if (teamBActive.length === 0 && teamAActive.length > 0) {
    // Team A wins
    return deepFreeze({
      ...match,
      participants: updatedParticipants,
      state: 'GG',
      outcome: 'team_a',
      ggStartedAt: timestamp,
    });
  }

  // Combat is still ongoing
  return deepFreeze({
    ...match,
    participants: updatedParticipants,
  });
}

/**
 * Checks if the active match has exceeded the 5-minute (300,000 ms) maximum duration.
 * If exceeded, transitions to GG with outcome DRAW.
 */
export function checkTimeout(match: ColosseumMatch, currentTimestamp: number): ColosseumMatch {
  if (match.state !== 'ACTIVE') {
    throw new ColosseumEngineError(
      'INVALID_STATE_TRANSITION',
      `Cannot check timeout in state '${match.state}'. Expected 'ACTIVE'.`
    );
  }
  if (typeof currentTimestamp !== 'number' || !Number.isFinite(currentTimestamp)) {
    throw new ColosseumEngineError('INVALID_ARGUMENT', `Invalid timestamp: ${String(currentTimestamp)}`);
  }

  const combatStart = match.combatStartedAt ?? match.stagingStartedAt ?? match.createdAt;
  const elapsed = currentTimestamp - combatStart;

  if (elapsed >= MAX_MATCH_DURATION_MS) {
    return deepFreeze({
      ...match,
      state: 'GG',
      outcome: 'DRAW',
      ggStartedAt: currentTimestamp,
    });
  }

  return match;
}

/**
 * Settles a match that is in the GG state.
 * Requires the 6-second GG celebration window to have elapsed unless allowEarlySettlement is true.
 * Derives all payouts, house fees, refunds, and Glory Elo rating deltas.
 */
export function settleMatch(
  match: ColosseumMatch,
  timestamp: number,
  options?: { allowEarlySettlement?: boolean }
): ColosseumMatch {
  if (match.state !== 'GG') {
    throw new ColosseumEngineError(
      'INVALID_STATE_TRANSITION',
      `Cannot settle match in state '${match.state}'. Expected 'GG'.`
    );
  }
  if (!match.outcome) {
    throw new ColosseumEngineError('INVALID_STATE_TRANSITION', 'Cannot settle match with undefined outcome');
  }

  const ggStart = match.ggStartedAt ?? match.combatStartedAt ?? match.createdAt;
  const ggElapsed = timestamp - ggStart;

  if (!options?.allowEarlySettlement && ggElapsed < GG_DURATION_MS) {
    throw new ColosseumEngineError(
      'GG_WINDOW_NOT_EXPIRED',
      `GG handshake window requires ${GG_DURATION_MS}ms, elapsed: ${ggElapsed}ms`
    );
  }

  const settlement = computeSettlement(match, timestamp);

  return deepFreeze({
    ...match,
    state: 'SETTLED',
    settledAt: timestamp,
    settlement,
  });
}

/**
 * Cancels a match during QUEUED or STAGING.
 * Issues 100% full refunds, 0 fees, and 0 Elo changes.
 */
export function cancelMatch(match: ColosseumMatch, reason: string, timestamp: number): ColosseumMatch {
  if (match.state !== 'QUEUED' && match.state !== 'STAGING' && !(match.state==='ACTIVE'&&!isRankedMatch(match))) {
    throw new ColosseumEngineError(
      'INVALID_STATE_TRANSITION',
      `Cannot cancel match in state '${match.state}'. Active ranked results require their normal outcome.`
    );
  }
  if (!reason || typeof reason !== 'string' || reason.trim() === '') {
    throw new ColosseumEngineError('INVALID_ARGUMENT', 'Cancellation reason must be a non-empty string');
  }

  const settlement = computeCancellationSettlement(match, timestamp);

  return deepFreeze({
    ...match,
    state: 'CANCELLED',
    cancelledAt: timestamp,
    cancelReason: reason.trim(),
    outcome: 'DRAW',
    settlement,
  });
}

// ============================================================================
// Settlement Mathematics & Conservation
// ============================================================================

function computeSettlement(match: ColosseumMatch, settledAt: number): ColosseumSettlement {
  if(!isRankedMatch(match))return practiceSettlement(match,settledAt,match.outcome!);
  const economics = getWagerEconomics(match.mode, match.stakeTier);
  const outcome = match.outcome!;

  if (outcome === 'DRAW') {
    // 100% full refund of original stakes to all participants (even disconnected)
    // House fee = 0, burn = 0, lottery funding = 0, Elo delta = 0 for everyone.
    const playerSettlements: PlayerSettlement[] = match.participants.map(p => ({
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
      isEliminated: p.isEliminated,
    }));

    const totalRefunds = economics.totalPot;

    return deepFreeze({
      matchId: match.matchId,
      mode: match.mode,
      stakeTier: match.stakeTier,
      outcome: 'DRAW',
      totalPot: economics.totalPot,
      houseFee: 0,
      totalPayouts: 0,
      totalRefunds,
      playerSettlements,
      settledAt,
    });
  }

  // Decisive outcome: 'team_a' or 'team_b'
  const winningTeam: MatchTeam = outcome;
  const losingTeam: MatchTeam = winningTeam === 'team_a' ? 'team_b' : 'team_a';

  const winningParticipants = match.participants.filter(p => p.team === winningTeam);
  const losingParticipants = match.participants.filter(p => p.team === losingTeam);

  // 1. Elo Calculation
  let eloDelta = 0;
  if (match.mode === '1v1') {
    const winner = winningParticipants[0];
    const loser = losingParticipants[0];
    eloDelta = calculateDecisiveEloDelta(winner.initialRating, loser.initialRating);
  } else {
    // 2v2: arithmetic mean of prematch frozen ratings
    const winningTeamRating = calculateTeamAverageRating(winningParticipants.map(p => p.initialRating));
    const losingTeamRating = calculateTeamAverageRating(losingParticipants.map(p => p.initialRating));
    eloDelta = calculateDecisiveEloDelta(winningTeamRating, losingTeamRating);
  }

  // 2. Coin Payout Calculation
  // Older in-flight matches carry timestamps only. Equal timestamps are
  // ambiguous in those records, so retain their original settlement rule.
  const forfeitsPurse = (p: ColosseumParticipant): boolean =>
    p.isDisconnected && (match.mode !== '2v2' ||
      (p.disconnectedWhileAlive ?? !(p.eliminatedAt !== undefined &&
        p.disconnectedAt !== undefined && p.eliminatedAt < p.disconnectedAt)));
  const soloClutch = match.mode === '2v2' && winningParticipants.filter(p => !forfeitsPurse(p)).length === 1;

  const playerSettlements: PlayerSettlement[] = match.participants.map(p => {
    const isWinner = p.team === winningTeam;

    let payout = 0;
    let ratingDelta = 0;
    let newRating = p.initialRating;

    if (isWinner) {
      if (!forfeitsPurse(p)) {
        payout = soloClutch ? economics.soloClutchPayout : economics.normalPerWinnerPayout;
      }
      if (!p.isDisconnected) {
        ratingDelta = eloDelta;
        newRating = p.initialRating + eloDelta;
      }
    } else {
      // Loser: payout 0; loses Elo clamped at GLORY_ELO_FLOOR (500)
      // Disconnected losers also take normal losing deduction
      payout = 0;
      newRating = Math.max(GLORY_ELO_FLOOR, p.initialRating - eloDelta);
      ratingDelta = newRating - p.initialRating; // <= 0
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
      isEliminated: p.isEliminated,
    };
  });

  const totalPayouts = playerSettlements.reduce((sum, ps) => sum + ps.payout, 0);
  const totalRefunds = 0;
  const houseFee = economics.houseFee;

  // Macro-invariant check: totalPot === houseFee + totalPayouts + totalRefunds
  if (economics.totalPot !== houseFee + totalPayouts + totalRefunds) {
    throw new ColosseumEngineError(
      'CONSERVATION_VIOLATION',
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
    settledAt,
  });
}

function computeCancellationSettlement(match: ColosseumMatch, settledAt: number): ColosseumSettlement {
  if(!isRankedMatch(match))return practiceSettlement(match,settledAt,'DRAW');
  const economics = getWagerEconomics(match.mode, match.stakeTier);

  const playerSettlements: PlayerSettlement[] = match.participants.map(p => ({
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
    isEliminated: p.isEliminated,
  }));

  return deepFreeze({
    matchId: match.matchId,
    mode: match.mode,
    stakeTier: match.stakeTier,
    outcome: 'DRAW',
    totalPot: economics.totalPot,
    houseFee: 0,
    totalPayouts: 0,
    totalRefunds: economics.totalPot,
    playerSettlements,
    settledAt,
  });
}

function practiceSettlement(match:ColosseumMatch,settledAt:number,outcome:MatchOutcome):ColosseumSettlement {
  if(isRankedMatch(match)||!['CASUAL','FFA'].includes(match.kind)||match.stakeTier!==null)throw new ColosseumEngineError('INVALID_ARGUMENT','Practice cannot carry a paid stake');
  return deepFreeze({matchId:match.matchId,mode:match.mode,kind:match.kind,stakeTier:null,outcome,totalPot:0,houseFee:0,totalPayouts:0,totalRefunds:0,settledAt,
    playerSettlements:match.participants.map(p=>({playerId:p.playerId,team:p.team,initialStake:0,payout:0,refund:0,netCoinChange:0,
      initialRating:p.initialRating,newRating:p.initialRating,ratingDelta:0,isDisconnected:p.isDisconnected,isEliminated:p.isEliminated}))});
}

// ============================================================================
// Query & Diagnostic Helpers
// ============================================================================

export function getParticipant(match: ColosseumMatch, playerId: string): ColosseumParticipant | undefined {
  return match.participants.find(p => p.playerId === playerId);
}

export function getActiveFighters(match: ColosseumMatch, team?: MatchTeam): readonly ColosseumParticipant[] {
  return match.participants.filter(p => {
    if (p.isEliminated || p.isDisconnected) return false;
    if (team !== undefined && p.team !== team) return false;
    return true;
  });
}

export function getTeamParticipants(match: ColosseumMatch, team: MatchTeam): readonly ColosseumParticipant[] {
  return match.participants.filter(p => p.team === team);
}

export function getTeamAverageRating(match: ColosseumMatch, team: MatchTeam): number {
  const members = getTeamParticipants(match, team);
  return calculateTeamAverageRating(members.map(m => m.initialRating));
}

export function getMatchDuration(match: ColosseumMatch, currentTimestamp: number = Date.now()): number {
  const start = match.combatStartedAt ?? match.stagingStartedAt ?? match.createdAt;
  const end = match.settledAt ?? match.cancelledAt ?? match.ggStartedAt ?? currentTimestamp;
  return Math.max(0, end - start);
}

export function isMatchTimedOut(match: ColosseumMatch, currentTimestamp: number): boolean {
  if (match.state !== 'ACTIVE') return false;
  const start = match.combatStartedAt ?? match.stagingStartedAt ?? match.createdAt;
  return (currentTimestamp - start) >= MAX_MATCH_DURATION_MS;
}

export function isMatchTerminal(state: ColosseumMatchState): boolean {
  return state === 'SETTLED' || state === 'CANCELLED';
}
