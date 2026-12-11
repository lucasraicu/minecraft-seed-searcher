/**
 * Bedrock Runtime Combat & Zero-Loss Adapter
 *
 * Implements authoritative runtime combat coordination for Colosseum arena duels
 * and wilderness combat in accordance with GEMINI_FULL_IMPLEMENTATION_PLAN.md:
 *
 * SPECIFICATION & ARCHITECTURAL GUARANTEES:
 * 1. Zone Classification:
 *    - PLAZA_SAFE: Safe zone around central bank and plaza. All combat damage strictly cancelled.
 *    - ARENA: Colosseum fighting pit. Controlled gladiatorial combat. Zero item loss,
 *      zero armor durability loss, zero deaths/graves.
 *    - WILDERNESS: Standard open world outside protected zones. Standard PvP/PvE,
 *      10-second combat tagging, killstreak progression and powers.
 * 2. Arena Zero-Loss KO Interception:
 *    - Synchronously cancels lethal damage in pre-hurt callback (EntityHurtBeforeEvent.cancel = true).
 *    - Zero synchronous world/native health mutations inside pre-hurt callback; all side-effects queued.
 *    - Synchronously marks fighter eliminated in match state machine (colosseum_engine.ts).
 *    - Deferred restoration: restores full health (20 HP) and full saturation in writable server tick phase,
 *      prevents further damage, transitions to safe spectator / wait mode during 2v2 teammate's ongoing fight.
 *    - In 2v2: first KO does NOT heal other active fighters; all restore at final match result.
 *    - GG Phase: 6 seconds (GG_DURATION_MS = 6000) celebration / handshake countdown before safe plaza return.
 *      All non-lethal damage during GG phase is strictly cancelled.
 *    - Restores armor durability to pre-match snapshot (zero wear/degradation).
 *    - Teleports players back to designated safe plaza spawn point upon settlement.
 * 3. Arena Disconnect Handling:
 *    - Disconnected 1v1 player forfeits immediately to opponent.
 *    - Disconnected 2v2 player is eliminated; teammate continues. Solo winner receives entire 90%
 *      team purse (18, 36, or 90 coins).
 *    - Draw (>5 min timeout or simultaneous final KOs): 100% full refunds of original stakes to all players.
 *    - Reconnecting arena player recovers at safe plaza spawn point with full health and saturation.
 * 4. Wilderness Combat Tagging & Durable Recovery:
 *    - 10-second tag after valid damaging player interaction between hunter and target.
 *    - Refreshes on each hit; expires after 10 seconds of no combat.
 *    - Tagged disconnect triggers combat log penalty: streak reset with cause 'TAGGED_DISCONNECT_EXECUTION'.
 *    - Emits durable kill evidence with stable settlementId; pending consequence flags (grave, settlement)
 *      are retained and NEVER discarded on lookup/reconnect until verified external acknowledgment.
 * 5. Wilderness Streak Powers Application & Arena Suppression:
 *    - Connected with streak_powers.ts:
 *      - Wilderness: apply Speed I and Night Vision for streaks 5+, Melee Flame Strikes (2.5s burn),
 *        jump-crit Slowness (2s), passive Strength I at 7+, Phoenix Defiance fatal-hit interception (restores 8 HP, 4s Speed II,
 *        pushes enemies ~5 blocks).
 *      - Arena: ALL streak perks, absorption, fire, speed, and Phoenix are STRICTLY SUPPRESSED.
 * 6. Equipment Custody Admission Gate:
 *    - Staging and Combat transitions require explicit read/write custody qualification and a successful snapshot.
 *    - Fails closed on unqualified or missing custody ports.
 */

import {
  ColosseumMatch,
  ColosseumParticipant,
  ColosseumMode,
  StakeTier,
  MatchTeam,
  MatchOutcome,
  ColosseumMatchState,
  ColosseumSettlement,
  GG_DURATION_MS,
  MAX_MATCH_DURATION_MS,
  createMatch,
  startStaging,
  beginProtectedCountdown as recordProtectedCountdown,
  startCombat,
  recordKnockout,
  recordSimultaneousKnockout,
  recordDisconnect,
  checkTimeout,
  settleMatch,
  cancelMatch,
  getActiveFighters,
  getParticipant,
  isMatchTimedOut,
} from '../core/colosseum_engine.js';

import {
  PlayerStreakState,
  EffectiveStreakPowers,
  MeleeHitEffects,
  PhoenixLifelineResult,
  StreakResetResult,
  StreakResetCause,
  createInitialStreakState,
  evaluateEffectivePowers,
  passiveStrengthLevel,
  evaluateMeleeHit,
  canTriggerPhoenix,
  processPhoenixLifeline,
  processStreakReset,
  PHOENIX_HP_RESTORED,
  PHOENIX_SPEED_LEVEL,
  PHOENIX_SPEED_DURATION_SECONDS,
  PHOENIX_KNOCKBACK_BLOCKS,
  PHOENIX_SOUND_CUE,
  formatPhoenixAnnouncement,
} from '../core/streak_powers.js';

// ============================================================================
// Types & Interfaces
// ============================================================================

export type CombatZoneType = 'PLAZA_SAFE' | 'ARENA' | 'WILDERNESS';

export interface Coordinate3D {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface BoundingBox3D {
  readonly min: Coordinate3D;
  readonly max: Coordinate3D;
}

export interface CombatZoneConfig {
  readonly dimension: string;
  readonly plazaSafeBounds: BoundingBox3D;
  readonly arenaBounds: BoundingBox3D;
  readonly arenaPublicBounds?:BoundingBox3D;
  readonly arenaFloorSections?: readonly BoundingBox3D[];
  readonly arenaTeamSpawns?: Readonly<Record<'team_a'|'team_b',readonly Coordinate3D[]>>;
  readonly arenaFfaSpawns?:readonly Coordinate3D[];
  readonly safePlazaSpawn: Coordinate3D;
  readonly arenaSpectatorSpawn: Coordinate3D;
  readonly combatTagDurationMs: number;
  readonly ggDurationMs: number;
  readonly maxMatchDurationMs: number;
  readonly bankBounds?: BoundingBox3D;
  /** Current committed bank geometry, including a bank commissioned after startup. */
  readonly getCommissionedBank?: () => {readonly dimension:string;readonly bounds:BoundingBox3D} | undefined;
  /** Personal gear may wear normally; native KO/inventory protection must still qualify. */
  readonly allowEquipmentWear?: boolean;
  /** Approved native-death arena. Legacy knockout fixtures remain isolated until migrated. */
  readonly arenaNativeDeaths?: boolean;
  readonly withdrawPractice?:(accountId:string,reason:'BOUNDARY'|'DISCONNECT')=>ColosseumMatch|undefined;
  /** Authoritative predicate checking if bounty combat is permitted in plaza safe zone */
  readonly isBountyCombatAllowed?: (targetId: string, attackerId?: string) => boolean;
  /** Resolves native entity ID to authoritative account ID */
  readonly resolveAccountId?: (entityId: string) => string | undefined;
  /** Resolves authoritative account ID to native entity ID */
  readonly resolveEntityId?: (accountId: string) => string | undefined;
}

export const DEFAULT_COMBAT_ZONE_CONFIG: CombatZoneConfig = Object.freeze({
  dimension: 'minecraft:overworld',
  plazaSafeBounds: Object.freeze({
    min: Object.freeze({ x: 50, y: 50, z: 150 }),
    max: Object.freeze({ x: 150, y: 120, z: 250 }),
  }),
  arenaBounds: Object.freeze({
    min: Object.freeze({ x: 160, y: 50, z: 150 }),
    max: Object.freeze({ x: 220, y: 120, z: 250 }),
  }),
  safePlazaSpawn: Object.freeze({ x: 100, y: 71, z: 200 }),
  arenaSpectatorSpawn: Object.freeze({ x: 100, y: 71, z: 200 }),
  combatTagDurationMs: 10_000,
  ggDurationMs: GG_DURATION_MS,       // 6000 ms
  maxMatchDurationMs: MAX_MATCH_DURATION_MS, // 300000 ms (5 min)
});

export interface ArmorPieceSnapshot {
  readonly slot: number;
  readonly typeId: string;
  readonly damage: number;
}

export interface ArmorDurabilitySnapshot {
  readonly playerId: string;
  readonly timestamp: number;
  readonly pieces: readonly ArmorPieceSnapshot[];
}

export function isValidArmorSnapshot(snapshot: unknown, playerId: string): snapshot is ArmorDurabilitySnapshot {
  if (!snapshot || typeof snapshot !== 'object') return false;
  const s = snapshot as ArmorDurabilitySnapshot;
  if (s.playerId !== playerId || !Number.isSafeInteger(s.timestamp) || s.timestamp < 0 ||
    !Array.isArray(s.pieces) || s.pieces.length > 6) return false;
  const slots = new Set<number>();
  return s.pieces.every(piece => {
    if (!piece || !Number.isSafeInteger(piece.slot) || piece.slot < 0 || piece.slot > 5 || slots.has(piece.slot) ||
      typeof piece.typeId !== 'string' || !piece.typeId || piece.typeId.length > 256 ||
      !Number.isSafeInteger(piece.damage) || piece.damage < 0) return false;
    slots.add(piece.slot);return true;
  });
}

export interface CombatTagRecord {
  readonly playerId: string;
  readonly opponentId?: string;
  readonly taggedAt: number;
  readonly expiresAt: number;
}

export interface CombatDamageSource {
  readonly cause?: string;
  readonly damagingEntityId?: string;
  readonly isProjectile?: boolean;
}

export interface CombatPreHurtEvent {
  readonly hurtEntityId: string;
  readonly damage: number;
  readonly damageSource: CombatDamageSource;
  readonly hurtLocation: Coordinate3D;
  readonly hurtDimension: string;
  readonly resolutionTick?: number;
  /** Native callback health includes base damage but precedes absorption; unresolved shields must never infer KO. */
  readonly healthPhase?:'PRE_DAMAGE'|'POST_DAMAGE';
  readonly observedHealthAfterDamage?:number;
  readonly absorptionUnresolved?:boolean;
  /** Fresh native hand-slot observation; vanilla Totem wins over Phoenix in wilderness. */
  readonly heldTotem?:boolean;
  /** Production requires a current durable arming lease; pure reference ports may omit it. */
  readonly phoenixAuthorized?:boolean;
  cancel: boolean;
}

export type DeferredCombatMutationType =
  | 'RESTORE_HEALTH_SATURATION'
  | 'RESTORE_ARMOR_DURABILITY'
  | 'TELEPORT'
  | 'APPLY_EFFECT'
  | 'REMOVE_EFFECT'
  | 'PLAY_SOUND'
  | 'APPLY_KNOCKBACK'
  | 'BROADCAST_MESSAGE'
  | 'SEND_MESSAGE';

export interface DeferredCombatMutation {
  readonly type: DeferredCombatMutationType;
  readonly targetId?: string;
  readonly location?: Coordinate3D;
  readonly dimension?: string;
  readonly effectName?: string;
  readonly durationTicks?: number;
  readonly amplifier?: number;
  readonly soundName?: string;
  readonly knockbackStrength?: number;
  readonly message?: string;
  readonly hp?: number;
  readonly saturation?: number;
  readonly timestamp: number;
  readonly sessionIdentity?: string;
  readonly armorSnapshot?: ArmorDurabilitySnapshot;
  readonly verifyArenaEntrance?:true;
}

export interface PlazaRestorationRecord {
  readonly restorationId: string;
  readonly playerId: string;
  readonly timestamp: number;
  readonly sessionIdentity?: string;
  readonly pending: boolean;
}

export interface CombatLoggingKillEvidence {
  readonly settlementId: string;
  readonly victimAccountId: string;
  readonly victimDisplayName?: string;
  readonly attackerAccountId?: string;
  readonly attackerDisplayName?: string;
  readonly timestamp: number;
  readonly streakReset: StreakResetResult;
  readonly pendingGrave: boolean;
  readonly pendingSettlement: boolean;
  readonly sessionIdentity?: string;
}

export interface CombatRecoveryStateSnapshot {
  readonly version: 2;
  readonly plazaRestorations: readonly PlazaRestorationRecord[];
  readonly combatLogEvidences: readonly CombatLoggingKillEvidence[];
}

export type CombatHurtActionType =
  | 'PLAZA_SAFE_CANCELLED'
  | 'ARENA_OUTSIDER_CANCELLED'
  | 'ARENA_FRIENDLY_FIRE_CANCELLED'
  | 'ARENA_ELIMINATED_CANCELLED'
  | 'ARENA_GG_PHASE_CANCELLED'
  | 'ARENA_ZERO_LOSS_KO'
  | 'ARENA_SIMULTANEOUS_KO'
  | 'ARENA_NON_LETHAL'
  | 'ARENA_NATIVE_DAMAGE'
  | 'WILDERNESS_PHOENIX_INTERCEPTED'
  | 'WILDERNESS_STANDARD_HIT'
  | 'WILDERNESS_LETHAL_HIT';

export interface CombatHurtResult {
  readonly action: CombatHurtActionType;
  readonly cancelled: boolean;
  readonly match?: ColosseumMatch;
  readonly phoenixResult?: PhoenixLifelineResult;
  readonly streakReset?: StreakResetResult;
  readonly deferredMutations?: readonly DeferredCombatMutation[];
}

export interface PlayerMeleeAttackEvent {
  readonly attackerId: string;
  readonly targetId: string;
  readonly attackerLocation: Coordinate3D;
  readonly targetLocation: Coordinate3D;
  readonly dimension: string;
  readonly isJumpCrit: boolean;
}

export interface MeleeAttackResult {
  readonly allowed: boolean;
  readonly inArena: boolean;
  readonly hitEffects: MeleeHitEffects;
  readonly combatTagged: boolean;
}

export interface PlayerDisconnectResult {
  readonly playerId: string;
  readonly inArena: boolean;
  readonly wasCombatTagged: boolean;
  readonly match?: ColosseumMatch;
  readonly streakReset?: StreakResetResult;
  readonly evidence?: CombatLoggingKillEvidence;
}

export interface PlayerReconnectResult {
  readonly playerId: string;
  readonly restoredAtPlaza: boolean;
  readonly healthRestored: boolean;
  readonly restorationPending?: boolean;
  readonly restorationScheduled?: boolean;
  readonly restorationId?: string;
  readonly combatLogExecuted?: boolean;
  readonly evidence?: CombatLoggingKillEvidence;
}

export interface CombatRuntimeTickResult {
  readonly timestamp: number;
  readonly timedOutMatches: readonly ColosseumMatch[];
  readonly settledMatches: readonly ColosseumMatch[];
  readonly expiredTagsCount: number;
  readonly processedMutationsCount?: number;
}

export class CombatRuntimeError extends Error {
  constructor(public readonly code: string, message: string) {
    super(`[CombatRuntime:${code}] ${message}`);
    this.name = 'CombatRuntimeError';
  }
}

/**
 * Port interface abstracting Minecraft BDS interactions for clean test mockability.
 */
export interface CombatEnvironmentPort {
  teleportPlayer(playerId: string, location: Coordinate3D, dimension?: string): void;
  restoreHealthAndSaturation(playerId: string, health?: number, saturation?: number): void;
  applyEffect(playerId: string, effect: string, durationTicks: number, amplifier: number): void;
  removeEffect(playerId: string, effect: string): void;
  setOnFire(playerId: string, durationSeconds: number): void;
  applyKnockback(targetId: string, sourceLocation: Coordinate3D, blocks: number): void;
  broadcastMessage(message: string): void;
  sendMessage(playerId: string, message: string): void;
  playSound(playerId: string, sound: string): void;
  getPlayerHealth(playerId: string): { currentValue: number; effectiveMax: number } | undefined;
  setPlayerHealth?(playerId: string, hp: number): void;
  getArmorDurability?(playerId: string): ArmorDurabilitySnapshot | undefined;
  setArmorDurability?(playerId: string, snapshot: ArmorDurabilitySnapshot): void;
  isArenaCustodyQualified?(playerId: string): boolean;
  getSessionIdentity?(playerId: string): string | undefined;
  isSafeArenaSpawn?(location:Coordinate3D,dimension:string):boolean;
  getPlayerPosition?(playerId:string):{location:Coordinate3D;dimension:string}|undefined;
}

// ============================================================================
// Pure Zone Classification Helpers
// ============================================================================

export function isInsideBoundingBox(pos: Coordinate3D, box: BoundingBox3D): boolean {
  return (
    pos.x >= box.min.x && pos.x <= box.max.x &&
    pos.y >= box.min.y && pos.y <= box.max.y &&
    pos.z >= box.min.z && pos.z <= box.max.z
  );
}

export function projectedHealthAfterHit(event:CombatPreHurtEvent,currentHealth:number):number {
 if(!Number.isFinite(event.damage)||event.damage<0||!Number.isFinite(currentHealth))throw new CombatRuntimeError('INVALID_HEALTH_OBSERVATION','Invalid damage/health observation');
 if(event.healthPhase==='POST_DAMAGE'){
  if(event.absorptionUnresolved===true)throw new CombatRuntimeError('ABSORPTION_UNQUALIFIED','Native absorption must be resolved before damage classification');
  if(!Number.isFinite(event.observedHealthAfterDamage))throw new CombatRuntimeError('INVALID_HEALTH_OBSERVATION','Native post-damage health is unavailable');
  return Math.max(0,event.observedHealthAfterDamage!);
 }
 if(event.healthPhase!==undefined&&event.healthPhase!=='PRE_DAMAGE')throw new CombatRuntimeError('INVALID_HEALTH_OBSERVATION','Unknown hurt callback health phase');
 return Math.max(0,currentHealth-event.damage);
}

export function classifyCombatZone(
  location: Coordinate3D,
  dimension: string,
  config: CombatZoneConfig = DEFAULT_COMBAT_ZONE_CONFIG
): CombatZoneType {
  const bank=config.getCommissionedBank?config.getCommissionedBank():config.bankBounds?{dimension:config.dimension,bounds:config.bankBounds}:undefined;
  if(bank&&dimension===bank.dimension&&isInsideBoundingBox(location,bank.bounds))return 'PLAZA_SAFE';
  if (dimension !== config.dimension) {
    return 'WILDERNESS';
  }
  if(config.arenaPublicBounds&&isInsideBoundingBox(location,config.arenaPublicBounds))return 'ARENA';
  if (isInsideBoundingBox(location, config.plazaSafeBounds)) {
    return 'PLAZA_SAFE';
  }
  if (isInsideBoundingBox(location, config.arenaBounds) && (!config.arenaFloorSections || config.arenaFloorSections.some(section=>isInsideBoundingBox(location,section)))) {
    return 'ARENA';
  }
  return 'WILDERNESS';
}

// ============================================================================
// Deep Cloning and Immutability Helpers
// ============================================================================

export function deepClone<T>(obj: T): T {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(deepClone) as unknown as T;
  }
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    copy[k] = deepClone(v);
  }
  return copy as T;
}

export function deepFreeze<T>(obj: T): Readonly<T> {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  Object.freeze(obj);
  for (const key of Object.keys(obj)) {
    const val = (obj as any)[key];
    if (val !== null && typeof val === 'object' && !Object.isFrozen(val)) {
      deepFreeze(val);
    }
  }
  return obj;
}

// ============================================================================
// CombatRuntime Class
// ============================================================================

export class CombatRuntime {
  public readonly config: CombatZoneConfig;
  private readonly env?: CombatEnvironmentPort;

  // Arena matches state
  private readonly matches = new Map<string, ColosseumMatch>();
  private readonly stagedFfaPlayers = new Map<string,string>();
  private readonly groupStaging = new Map<string,{placements:Map<string,boolean>;usesReturnJournal:boolean}>();
  private readonly pendingArenaDeaths = new Map<string,{matchId:string;tick:number;timestamp:number;players:Set<string>}>();
  private readonly unacknowledgedArenaResults=new Map<string,ColosseumMatch>();
  private readonly playerToMatchId = new Map<string, string>();
  private readonly eliminatedFighters = new Set<string>();
  private readonly durabilitySnapshots = new Map<string, ArmorDurabilitySnapshot>();
  private readonly unavailableArenaPositions = new Map<string,number>();
  private readonly pendingPlazaRestorations = new Map<string, PlazaRestorationRecord>();
  private readonly combatLogEvidences = new Map<string, CombatLoggingKillEvidence>();

  // Player health tracking (internal simulation/cache only - never invokes native env synchronously)
  private readonly playerHealthMap = new Map<string, number>();

  // Deferred mutations queue for restricted Script API execution contexts
  private readonly deferredMutations: DeferredCombatMutation[] = [];

  // Recent knockouts tracking for shared tick resolution boundary (mutual KO / DRAW), keyed by matchId
  private readonly recentKnockoutsByMatch = new Map<string, Array<{ playerId: string; team: string; matchId: string; tick: number }>>();

  // Match transition to GG tick tracking
  private readonly matchGGTransitionTick = new Map<string, number>();

  // Wilderness combat tags
  private readonly combatTags = new Map<string, CombatTagRecord>();

  // Wilderness player streak state store
  private readonly streakStates = new Map<string, PlayerStreakState>();

  // Bidirectional identity mappings (native entity ID <-> authoritative account ID)
  private readonly entityToAccount = new Map<string, string>();
  private readonly accountToEntity = new Map<string, string>();

  constructor(config?: Partial<CombatZoneConfig>, env?: CombatEnvironmentPort) {
    this.config = Object.freeze({
      dimension: config?.dimension ?? DEFAULT_COMBAT_ZONE_CONFIG.dimension,
      plazaSafeBounds: config?.plazaSafeBounds ?? DEFAULT_COMBAT_ZONE_CONFIG.plazaSafeBounds,
      arenaBounds: config?.arenaBounds ?? DEFAULT_COMBAT_ZONE_CONFIG.arenaBounds,
      arenaPublicBounds:config?.arenaPublicBounds,
      arenaFloorSections: config?.arenaFloorSections,
      arenaTeamSpawns: config?.arenaTeamSpawns,
      arenaFfaSpawns:config?.arenaFfaSpawns,
      safePlazaSpawn: config?.safePlazaSpawn ?? DEFAULT_COMBAT_ZONE_CONFIG.safePlazaSpawn,
      arenaSpectatorSpawn: config?.arenaSpectatorSpawn ?? DEFAULT_COMBAT_ZONE_CONFIG.arenaSpectatorSpawn,
      combatTagDurationMs: config?.combatTagDurationMs ?? DEFAULT_COMBAT_ZONE_CONFIG.combatTagDurationMs,
      ggDurationMs: config?.ggDurationMs ?? DEFAULT_COMBAT_ZONE_CONFIG.ggDurationMs,
      maxMatchDurationMs: config?.maxMatchDurationMs ?? DEFAULT_COMBAT_ZONE_CONFIG.maxMatchDurationMs,
      allowEquipmentWear: config?.allowEquipmentWear,
      arenaNativeDeaths: config?.arenaNativeDeaths,
      withdrawPractice:config?.withdrawPractice,
      isBountyCombatAllowed: config?.isBountyCombatAllowed,
      resolveAccountId: config?.resolveAccountId,
      resolveEntityId: config?.resolveEntityId,
      bankBounds: config?.bankBounds,
      getCommissionedBank: config?.getCommissionedBank,
    });
    this.env = env;
  }

  public getEnvironmentPort(): CombatEnvironmentPort | undefined {
    return this.env;
  }

  // --------------------------------------------------------------------------
  // Deferred Combat Mutations Queue
  // --------------------------------------------------------------------------

  public enqueueDeferredMutation(mutation: DeferredCombatMutation): void {
    if(this.config.allowEquipmentWear && mutation.type==='RESTORE_ARMOR_DURABILITY')return;
    const targetEntity = mutation.targetId ? this.resolveEntityId(mutation.targetId) : undefined;
    const sessionToken = mutation.targetId ?
      (this.env?.getSessionIdentity?.(mutation.targetId) ?? (targetEntity ? this.env?.getSessionIdentity?.(targetEntity) : undefined)) : undefined;
    this.deferredMutations.push({...mutation,
      sessionIdentity: sessionToken,
      armorSnapshot:mutation.type === 'RESTORE_ARMOR_DURABILITY' && mutation.targetId ?
        deepClone(this.durabilitySnapshots.get(mutation.targetId)) : undefined});
  }

  public drainDeferredMutations(): DeferredCombatMutation[] {
    return this.deferredMutations.splice(0, this.deferredMutations.length);
  }

  public getDeferredQueueLength(): number {
    return this.deferredMutations.length;
  }

  /** True when tick() and the persisted recovery state have nothing in flight: no match, staging,
   * pending arena death or result, deferred mutation, combat tag or plaza restoration. */
  public isQuiescent(): boolean {
    return this.matches.size === 0 && this.stagedFfaPlayers.size === 0 && this.groupStaging.size === 0 &&
      this.pendingArenaDeaths.size === 0 && this.unacknowledgedArenaResults.size === 0 &&
      this.deferredMutations.length === 0 && this.combatTags.size === 0 && this.pendingPlazaRestorations.size === 0;
  }

  public processDeferredMutations(): number {
    let processedCount = 0;
    while (this.deferredMutations.length > 0) {
      const m = this.deferredMutations[0];
      try {
        this.executeDeferredMutation(m);
        this.deferredMutations.shift();
        processedCount++;
      } catch (err) {
        // Retain failed and remaining work in deferred queue; surface failure, no acknowledgment
        throw err;
      }
    }
    return processedCount;
  }

  private executeDeferredMutation(m: DeferredCombatMutation): void {
    const target = m.targetId ? (this.resolveEntityId(m.targetId) ?? m.targetId) : undefined;
    if (m.targetId && this.env?.getSessionIdentity) {
      const current = (target ? this.env.getSessionIdentity(target) : undefined) ?? this.env.getSessionIdentity(m.targetId);
      if (!current || current !== m.sessionIdentity) {
        throw new CombatRuntimeError('STALE_SESSION', `Deferred effect belongs to another incarnation of ${m.targetId}`);
      }
    }
    switch (m.type) {
      case 'RESTORE_HEALTH_SATURATION':
        if (target) {
          // Avoid duplicate health native writes: exactly one writable owner
          if (this.env?.restoreHealthAndSaturation) {
            this.env.restoreHealthAndSaturation(target, m.hp, m.saturation);
          } else if (this.env?.setPlayerHealth && m.hp !== undefined) {
            this.env.setPlayerHealth(target, m.hp);
          }
        }
        break;
      case 'RESTORE_ARMOR_DURABILITY':
        if (target) {
          if (!m.armorSnapshot || !this.env?.setArmorDurability) {
            throw new CombatRuntimeError('CUSTODY_RESTORATION_UNAVAILABLE', 'Verified equipment preimage/writeback missing');
          }
          this.env.setArmorDurability(target,m.armorSnapshot);
        }
        break;
      case 'TELEPORT':
        if (target && m.location) {
          if(m.verifyArenaEntrance) {
            if(this.isAtPosition(this.env?.getPlayerPosition?.(target),m.location))break;
            if(this.env?.isSafeArenaSpawn?.(m.location,this.config.dimension)!==true) {
              throw new CombatRuntimeError('ARENA_RETURN_UNAVAILABLE','The configured arena entrance is obstructed or unloaded');
            }
          }
          this.env?.teleportPlayer(target, m.location, m.dimension);
          if(m.verifyArenaEntrance&&!this.isAtPosition(this.env?.getPlayerPosition?.(target),m.location)) {
            throw new CombatRuntimeError('ARENA_RETURN_UNVERIFIED','The arena entrance return could not be verified');
          }
        }
        break;
      case 'APPLY_EFFECT':
        if (target && m.effectName) {
          this.env?.applyEffect(
            target,
            m.effectName,
            m.durationTicks ?? 20,
            m.amplifier ?? 0
          );
        }
        break;
      case 'REMOVE_EFFECT':
        if (target && m.effectName) {
          this.env?.removeEffect(target, m.effectName);
        }
        break;
      case 'PLAY_SOUND':
        if (target && m.soundName) {
          this.env?.playSound(target, m.soundName);
        }
        break;
      case 'APPLY_KNOCKBACK':
        if (target && m.location) {
          this.env?.applyKnockback(
            target,
            m.location,
            m.knockbackStrength ?? 5
          );
        }
        break;
      case 'BROADCAST_MESSAGE':
        if (m.message) {
          this.env?.broadcastMessage(m.message);
        }
        break;
      case 'SEND_MESSAGE':
        if (target && m.message) {
          this.env?.sendMessage(target, m.message);
        }
        break;
    }
  }

  // --------------------------------------------------------------------------
  // Static & Instance Recovery Persistence
  // --------------------------------------------------------------------------

  public static clearGlobalRecoveryState(): void {
    // Retained for backwards compatibility without maintaining volatile module globals
  }

  public exportRecoveryState(): CombatRecoveryStateSnapshot {
    return deepFreeze(JSON.parse(JSON.stringify({
      version: 2,
      plazaRestorations: Array.from(this.pendingPlazaRestorations.values()).map(e => deepClone(e)),
      combatLogEvidences: Array.from(this.combatLogEvidences.values()).map(e => deepClone(e)),
    })) as CombatRecoveryStateSnapshot);
  }

  public getPendingPlazaRestoration(playerId: string): PlazaRestorationRecord | undefined {
    const existing = this.pendingPlazaRestorations.get(playerId);
    return existing ? deepClone(existing) : undefined;
  }

  public acknowledgePlazaRestoration(
    playerId: string,
    restorationId: string,
    sessionIdentity?: string
  ): boolean {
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

  private validateStreakResetResult(raw: unknown): StreakResetResult {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'streakReset must be a non-null object');
    }
    const obj = raw as Record<string, unknown>;
    const allowedKeys = new Set(['resetOccurred', 'cause', 'previousStreak', 'newState', 'effectivePowers']);
    for (const k of Object.keys(obj)) {
      if (!allowedKeys.has(k)) {
        throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', `Unsupported key in streakReset: ${k}`);
      }
    }
    if (typeof obj.resetOccurred !== 'boolean') {
      throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'streakReset.resetOccurred must be a boolean');
    }
    const validCauses = new Set(['WILDERNESS_PVP_DEATH', 'WILDERNESS_PVE_DEATH', 'TAGGED_DISCONNECT_EXECUTION']);
    if (typeof obj.cause !== 'string' || !validCauses.has(obj.cause)) {
      throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', `Invalid streakReset.cause: ${String(obj.cause)}`);
    }
    if (typeof obj.previousStreak !== 'number' || !Number.isSafeInteger(obj.previousStreak) || obj.previousStreak < 0) {
      throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'streakReset.previousStreak must be a safe non-negative integer');
    }

    // Validate newState
    if (!obj.newState || typeof obj.newState !== 'object' || Array.isArray(obj.newState)) {
      throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'streakReset.newState must be an object');
    }
    const state = obj.newState as Record<string, unknown>;
    const allowedStateKeys = new Set([
      'accountId',
      'displayName',
      'currentStreak',
      'killStreakBest',
      'slayerKillsTotal',
      'phoenixAvailable',
      'phoenixConsumedThisStreak',
      'totalAscensions',
      'lastAscensionTimestamp',
    ]);
    for (const k of Object.keys(state)) {
      if (!allowedStateKeys.has(k)) {
        throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', `Unsupported key in streakReset.newState: ${k}`);
      }
    }
    if (typeof state.accountId !== 'string' || state.accountId.trim() === '') {
      throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'newState.accountId must be a non-empty string');
    }
    if (typeof state.displayName !== 'string') {
      throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'newState.displayName must be a string');
    }
    for (const numKey of ['currentStreak', 'killStreakBest', 'slayerKillsTotal', 'totalAscensions']) {
      const v = state[numKey];
      if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) {
        throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', `newState.${numKey} must be a safe non-negative integer`);
      }
    }
    if (typeof state.phoenixAvailable !== 'boolean' || typeof state.phoenixConsumedThisStreak !== 'boolean') {
      throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'newState phoenix flags must be booleans');
    }
    if (state.lastAscensionTimestamp !== undefined) {
      if (typeof state.lastAscensionTimestamp !== 'number' || !Number.isSafeInteger(state.lastAscensionTimestamp) || state.lastAscensionTimestamp < 0) {
        throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'newState.lastAscensionTimestamp must be a safe non-negative integer');
      }
    }

    // Validate effectivePowers
    if (!obj.effectivePowers || typeof obj.effectivePowers !== 'object' || Array.isArray(obj.effectivePowers)) {
      throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'streakReset.effectivePowers must be an object');
    }
    const powers = obj.effectivePowers as Record<string, unknown>;
    const allowedPowerKeys = new Set([
      'streak',
      'inArena',
      'speedBuffLevel',
      'hasNightVision',
      'flameStrikesEnabled',
      'flameStrikesDurationSeconds',
      'thunderclapCritsEnabled',
      'thunderclapSlownessLevel',
      'thunderclapSlownessDurationSeconds',
      'onKillSpeedLevel',
      'onKillSpeedDurationSeconds',
      'onKillHungerRefill',
      'onKillSaturationRefill',
      'onKillAbsorptionHearts',
      'onKillAbsorptionHp',
      'onKillAbsorptionDurationSeconds',
      'phoenixDefianceEligible',
      'hunterRadarIntervalSeconds',
      'whiteWindTrail',
      'fieryAura',
      'civicBountyQualified',
    ]);
    for (const k of Object.keys(powers)) {
      if (!allowedPowerKeys.has(k)) {
        throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', `Unsupported key in streakReset.effectivePowers: ${k}`);
      }
    }
    for (const intKey of ['streak', 'speedBuffLevel', 'thunderclapSlownessLevel', 'onKillSpeedLevel', 'onKillAbsorptionHearts', 'onKillAbsorptionHp']) {
      const v = powers[intKey];
      if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) {
        throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', `effectivePowers.${intKey} must be a safe non-negative integer`);
      }
    }
    for (const numKey of ['flameStrikesDurationSeconds', 'thunderclapSlownessDurationSeconds', 'onKillSpeedDurationSeconds', 'onKillAbsorptionDurationSeconds', 'hunterRadarIntervalSeconds']) {
      const v = powers[numKey];
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
        throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', `effectivePowers.${numKey} must be a finite non-negative number`);
      }
    }
    for (const boolKey of ['inArena', 'hasNightVision', 'flameStrikesEnabled', 'thunderclapCritsEnabled', 'onKillHungerRefill', 'onKillSaturationRefill', 'phoenixDefianceEligible', 'whiteWindTrail', 'fieryAura', 'civicBountyQualified']) {
      if (typeof powers[boolKey] !== 'boolean') {
        throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', `effectivePowers.${boolKey} must be a boolean`);
      }
    }

    return deepFreeze(deepClone(obj as unknown as StreakResetResult));
  }

  public importRecoveryState(state: unknown): void {
    if (!state || typeof state !== 'object' || Array.isArray(state)) {
      throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'Recovery state must be a non-null object');
    }
    const snap = state as Record<string, unknown>;

    // Reject unsupported root keys
    const allowedRootKeys = new Set(['version', 'plazaRestorations', 'combatLogEvidences']);
    for (const k of Object.keys(snap)) {
      if (!allowedRootKeys.has(k)) {
        throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', `Unsupported root key in recovery state: ${k}`);
      }
    }

    if (snap.version !== 1 && snap.version !== 2) {
      throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', `Unsupported recovery state version: ${String(snap.version)}`);
    }

    if (!Array.isArray(snap.plazaRestorations)) {
      throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'plazaRestorations must be a required array');
    }
    if (!Array.isArray(snap.combatLogEvidences)) {
      throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'combatLogEvidences must be a required array');
    }
    if (snap.plazaRestorations.length > 256 || snap.combatLogEvidences.length > 256) {
      throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'Recovery registry exceeds bounded record count');
    }

    const newPendingPlaza = new Map<string, PlazaRestorationRecord>();
    const seenPlazaIds = new Set<string>();
    const seenPlazaRestorationIds = new Set<string>();

    for (const item of snap.plazaRestorations) {
      let plazaRecord: PlazaRestorationRecord;
      if (typeof item === 'string' && snap.version === 1) {
        const id = item.trim();
        if (id === '') {
          throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'Invalid plazaRestorations entry: empty string');
        }
        if (seenPlazaIds.has(id)) {
          throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', `Duplicate plazaRestorations entry: ${id}`);
        }
        seenPlazaIds.add(id);
        const restorationId = `plz_${id}`;
        plazaRecord = deepFreeze({
          restorationId,
          playerId: id,
          timestamp: 0,
          pending: true,
        });
      } else if (item && typeof item === 'object' && !Array.isArray(item)) {
        const rec = item as Record<string, unknown>;
        const allowedPlazaKeys = new Set(['restorationId', 'playerId', 'timestamp', 'sessionIdentity', 'pending']);
        for (const k of Object.keys(rec)) {
          if (!allowedPlazaKeys.has(k)) {
            throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', `Unsupported key in plazaRestoration: ${k}`);
          }
        }
        if (typeof rec.playerId !== 'string' || rec.playerId.trim() === '' || rec.playerId.length > 256) {
          throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'Invalid playerId in plazaRestoration');
        }
        if (typeof rec.restorationId !== 'string' || rec.restorationId.trim() === '' || rec.restorationId.length > 512) {
          throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'Invalid restorationId in plazaRestoration');
        }
        if (typeof rec.timestamp !== 'number' || !Number.isSafeInteger(rec.timestamp) || rec.timestamp < 0) {
          throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'Invalid timestamp in plazaRestoration');
        }
        if (rec.pending !== true || (rec.sessionIdentity !== undefined && (typeof rec.sessionIdentity !== 'string' || !rec.sessionIdentity || rec.sessionIdentity.length > 256))) {
          throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'Invalid restoration pending/session identity');
        }
        const pid = rec.playerId.trim();
        const rid = rec.restorationId.trim();
        if (seenPlazaIds.has(pid)) {
          throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', `Duplicate plazaRestorations playerId: ${pid}`);
        }
        if (seenPlazaRestorationIds.has(rid)) {
          throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', `Duplicate plazaRestorations restorationId: ${rid}`);
        }
        seenPlazaIds.add(pid);
        seenPlazaRestorationIds.add(rid);
        plazaRecord = deepFreeze({
          restorationId: rid,
          playerId: pid,
          timestamp: rec.timestamp,
          sessionIdentity: typeof rec.sessionIdentity === 'string' ? rec.sessionIdentity : undefined,
          pending: true,
        });
      } else {
        throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'Invalid plazaRestorations item');
      }
      newPendingPlaza.set(plazaRecord.playerId, plazaRecord);
    }

    const newCombatLog = new Map<string, CombatLoggingKillEvidence>();
    const seenVictims = new Set<string>();
    const seenSettlements = new Set<string>();

    for (const ev of snap.combatLogEvidences) {
      if (!ev || typeof ev !== 'object' || Array.isArray(ev)) {
        throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'Invalid combatLogEvidences entry: not an object');
      }
      const record = ev as Record<string, unknown>;

      // Strictly reject unsupported or monetary keys (no money gateway/storage gate bypass!)
      const allowedEvidenceKeys = new Set([
        'settlementId',
        'victimAccountId',
        'victimDisplayName',
        'attackerAccountId',
        'attackerDisplayName',
        'timestamp',
        'streakReset',
        'pendingGrave',
        'pendingSettlement',
        'sessionIdentity',
      ]);
      for (const k of Object.keys(record)) {
        if (!allowedEvidenceKeys.has(k)) {
          throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', `Unsupported or monetary key in combatLogEvidence: ${k}`);
        }
      }

      if (typeof record.victimAccountId !== 'string' || record.victimAccountId.trim() === '') {
        throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'victimAccountId must be a non-empty string');
      }
      if (typeof record.settlementId !== 'string' || record.settlementId.trim() === '') {
        throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'settlementId must be a non-empty string');
      }
      if (typeof record.timestamp !== 'number' || !Number.isSafeInteger(record.timestamp) || record.timestamp < 0) {
        throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'Invalid timestamp in combatLogEvidence');
      }
      if (typeof record.pendingGrave !== 'boolean' || typeof record.pendingSettlement !== 'boolean') {
        throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'pending flags must be booleans');
      }
      for (const key of ['victimAccountId','settlementId','victimDisplayName','attackerAccountId','attackerDisplayName','sessionIdentity']) {
        const value = record[key];
        if (value !== undefined && (typeof value !== 'string' || !value.trim() || value.length > 512)) {
          throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', `Invalid evidence string ${key}`);
        }
      }

      const victimId = record.victimAccountId.trim();
      const settlementId = record.settlementId.trim();

      if (seenVictims.has(victimId)) {
        throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', `Duplicate victimAccountId in recovery import: ${victimId}`);
      }
      if (seenSettlements.has(settlementId)) {
        throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', `Duplicate settlementId in recovery import: ${settlementId}`);
      }
      seenVictims.add(victimId);
      seenSettlements.add(settlementId);

      // Validate nested streakReset strictly (no casting!)
      const validatedStreakReset = this.validateStreakResetResult(record.streakReset);
      if (validatedStreakReset.newState.accountId !== victimId || validatedStreakReset.cause !== 'TAGGED_DISCONNECT_EXECUTION') {
        throw new CombatRuntimeError('MALFORMED_RECOVERY_STATE', 'Reset evidence does not belong to tagged-disconnect victim');
      }

      const validRecord: CombatLoggingKillEvidence = deepFreeze({
        settlementId,
        victimAccountId: victimId,
        victimDisplayName: typeof record.victimDisplayName === 'string' ? record.victimDisplayName : undefined,
        attackerAccountId: typeof record.attackerAccountId === 'string' ? record.attackerAccountId : undefined,
        attackerDisplayName: typeof record.attackerDisplayName === 'string' ? record.attackerDisplayName : undefined,
        timestamp: record.timestamp,
        streakReset: validatedStreakReset,
        pendingGrave: record.pendingGrave,
        pendingSettlement: record.pendingSettlement,
        sessionIdentity: typeof record.sessionIdentity === 'string' ? record.sessionIdentity : undefined,
      });

      newCombatLog.set(validRecord.victimAccountId, validRecord);
    }

    // Atomic commit: strictly update internal collections only after all records pass validation!
    this.pendingPlazaRestorations.clear();
    for (const [k, v] of newPendingPlaza.entries()) {
      this.pendingPlazaRestorations.set(k, v);
    }
    this.combatLogEvidences.clear();
    for (const [k, v] of newCombatLog.entries()) {
      this.combatLogEvidences.set(k, v);
    }
  }

  public acknowledgeCombatLogConsequence(
    victimId: string,
    settlementId: string,
    completed: { grave?: boolean; settlement?: boolean },
    sessionIdentity?: string
  ): { acknowledged: boolean; remainingPendingGrave: boolean; remainingPendingSettlement: boolean } {
    const accountId = this.resolveAccountId(victimId);
    const existing = this.combatLogEvidences.get(accountId);
    if (!existing || existing.settlementId !== settlementId) {
      return {
        acknowledged: false,
        remainingPendingGrave: false,
        remainingPendingSettlement: false,
      };
    }

    if (existing.sessionIdentity && sessionIdentity && existing.sessionIdentity !== sessionIdentity) {
      return {
        acknowledged: false,
        remainingPendingGrave: existing.pendingGrave,
        remainingPendingSettlement: existing.pendingSettlement,
      };
    }

    const updatedPendingGrave = completed.grave === true ? false : existing.pendingGrave;
    const updatedPendingSettlement = completed.settlement === true ? false : existing.pendingSettlement;

    if (!updatedPendingGrave && !updatedPendingSettlement) {
      // Both consequences fully verified and acknowledged
      this.combatLogEvidences.delete(accountId);
      return {
        acknowledged: true,
        remainingPendingGrave: false,
        remainingPendingSettlement: false,
      };
    }

    // Partial acknowledgment: retain record and never clear incomplete flags!
    const updated: CombatLoggingKillEvidence = deepFreeze({
      ...existing,
      pendingGrave: updatedPendingGrave,
      pendingSettlement: updatedPendingSettlement,
    });
    this.combatLogEvidences.set(accountId, updated);

    return {
      acknowledged: true,
      remainingPendingGrave: updatedPendingGrave,
      remainingPendingSettlement: updatedPendingSettlement,
    };
  }

  // --------------------------------------------------------------------------
  // Zone Classification
  // --------------------------------------------------------------------------

  public classifyZone(location: Coordinate3D, dimension = this.config.dimension): CombatZoneType {
    return classifyCombatZone(location, dimension, this.config);
  }

  // --------------------------------------------------------------------------
  // Health & Durability Helpers
  // --------------------------------------------------------------------------

  public setPlayerHealth(playerId: string, hp: number): void {
    const clamped = Math.max(0, Math.min(20, hp));
    this.playerHealthMap.set(playerId, clamped);
  }

  public setNativePlayerHealth(playerId: string, hp: number): void {
    const clamped = Math.max(0, Math.min(20, hp));
    this.playerHealthMap.set(playerId, clamped);
    if (this.env?.setPlayerHealth) {
      this.env.setPlayerHealth(playerId, clamped);
    }
  }

  public getPlayerHealth(playerId: string): { currentValue: number; effectiveMax: number } {
    if (this.env?.getPlayerHealth) {
      const live = this.env.getPlayerHealth(playerId);
      if (live && typeof live.currentValue === 'number') {
        return { currentValue: live.currentValue, effectiveMax: live.effectiveMax ?? 20 };
      }
    }
    const tracked = this.playerHealthMap.get(playerId);
    if (tracked !== undefined) {
      return { currentValue: tracked, effectiveMax: 20 };
    }
    return { currentValue: 20, effectiveMax: 20 };
  }

  public snapshotArmorDurability(playerId: string, timestamp = Date.now()): boolean {
    if (this.env?.getArmorDurability) {
      const snap = this.env.getArmorDurability(playerId);
      if (isValidArmorSnapshot(snap,playerId)) {
        this.durabilitySnapshots.set(playerId, deepFreeze(deepClone(snap)));
        return true;
      }
    }
    // Fail closed: never fabricate synthetic gear preimage
    return false;
  }

  public validateArenaEquipment(playerId: string): { qualified: boolean; reason?: string } {
    if (!this.env) {
      return { qualified: false, reason: 'ARMOR_CUSTODY_PORT_UNAVAILABLE' };
    }
    if(this.config.allowEquipmentWear) {
      return this.env.isArenaCustodyQualified?.(playerId)===true && !!this.env.getPlayerHealth(playerId) ?
        {qualified:true}:{qualified:false,reason:'ARENA_KNOCKOUT_INVENTORY_PROTECTION_NOT_QUALIFIED'};
    }
    if (!this.env.getArmorDurability || !this.env.setArmorDurability) {
      return { qualified: false, reason: 'ARMOR_CUSTODY_PORT_UNAVAILABLE' };
    }
    if (typeof this.env.isArenaCustodyQualified !== 'function' || !this.env.isArenaCustodyQualified(playerId)) {
      return { qualified: false, reason: 'ARENA_CUSTODY_NOT_QUALIFIED' };
    }
    const snap = this.env.getArmorDurability(playerId);
    if (!isValidArmorSnapshot(snap,playerId)) {
      return { qualified: false, reason: 'ARMOR_SNAPSHOT_FAILED' };
    }
    return { qualified: true };
  }

  public restoreArmorDurability(playerId: string): void {
    if(this.config.allowEquipmentWear)return;
    const snap = this.durabilitySnapshots.get(playerId);
    if (!snap) return;
    if (this.env?.setArmorDurability) {
      this.env.setArmorDurability(playerId, snap);
    }
  }

  // --------------------------------------------------------------------------
  // Streak State Management
  // --------------------------------------------------------------------------

  public getStreakState(playerId: string): PlayerStreakState {
    const accountId = this.resolveAccountId(playerId);
    let state = this.streakStates.get(accountId);
    if (!state) {
      state = createInitialStreakState(accountId);
      this.streakStates.set(accountId, state);
    }
    return state;
  }

  public setStreakState(playerId: string, state: PlayerStreakState): void {
    this.streakStates.set(this.resolveAccountId(playerId), state);
  }

  // --------------------------------------------------------------------------
  // Identity Resolution & Registration
  // --------------------------------------------------------------------------

  public bindPlayerIdentity(entityId: string, accountId: string): void {
    if (!entityId || !accountId) return;
    this.entityToAccount.set(entityId, accountId);
    this.accountToEntity.set(accountId, entityId);
    const matchId = this.playerToMatchId.get(accountId) ?? this.playerToMatchId.get(entityId);
    if (matchId) {
      this.playerToMatchId.set(entityId, matchId);
      this.playerToMatchId.set(accountId, matchId);
    }
  }

  public unbindPlayerIdentity(id: string): void {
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

  public resolveAccountId(id: string): string {
    return this.entityToAccount.get(id) ?? (this.config.resolveAccountId ? this.config.resolveAccountId(id) ?? id : id);
  }

  public resolveEntityId(id: string): string {
    return this.accountToEntity.get(id) ?? (this.config.resolveEntityId ? this.config.resolveEntityId(id) ?? id : id);
  }

  // --------------------------------------------------------------------------
  // Match Registration & Lifecycle
  // --------------------------------------------------------------------------

  public registerMatch(match: ColosseumMatch): void {
    if((match.kind==='CASUAL'||match.kind==='FFA')&&this.config.arenaNativeDeaths!==true)throw new CombatRuntimeError('NATIVE_DEATHS_REQUIRED','Casual/FFA cannot use the rejected predicted-knockout branch');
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

  public getMatch(matchId: string): ColosseumMatch | undefined {
    return this.matches.get(matchId);
  }

  public getPlayerActiveMatch(playerId: string): ColosseumMatch | undefined {
    let matchId = this.playerToMatchId.get(playerId);
    if (!matchId) {
      const acc = this.resolveAccountId(playerId);
      if (acc && acc !== playerId) {
        matchId = this.playerToMatchId.get(acc);
      }
    }
    if (!matchId) return undefined;
    return this.matches.get(matchId);
  }

  /**
   * Checks every living fighter in every staging/active match. A failure for one
   * fighter (unreadable position, obstructed or unverified return, held practice
   * withdrawal) must not stop the remaining fighters from being checked and
   * returned in the same pass. After the full pass the first failure is rethrown
   * unchanged so the caller still fences combat exactly as before.
   */
  public enforceArenaBoundaries():void {
    if(!this.config.arenaNativeDeaths||(!this.config.arenaTeamSpawns&&!this.config.arenaFfaSpawns))return;
    let firstFailure:unknown;let failed=false;
    for(const snapshot of [...this.matches.values()]){
      if((snapshot.state!=='STAGING'&&snapshot.state!=='ACTIVE')||
        (!this.config.arenaTeamSpawns&&snapshot.readyProtocol!==1))continue;
      for(const original of snapshot.participants){
        const match=this.matches.get(snapshot.matchId);
        if(!match||(match.state!=='STAGING'&&match.state!=='ACTIVE'))break;
        const participant=match===snapshot?original:match.participants.find(row=>row.playerId===original.playerId);
        if(!participant)continue;
        try{this.enforceParticipantBoundary(match,participant);}
        catch(error){if(!failed){failed=true;firstFailure=error;}}
      }
    }
    if(failed)throw firstFailure;
  }

  private reviewedStart(match:ColosseumMatch,participant:ColosseumParticipant):Coordinate3D|undefined {
    if(match.kind==='FFA'){
      return this.config.arenaFfaSpawns?.[match.participants.findIndex(p=>p.playerId===participant.playerId)];
    }
    if(participant.team!=='team_a'&&participant.team!=='team_b')return;
    const index=match.participants.filter(p=>p.team===participant.team).findIndex(p=>p.playerId===participant.playerId);
    return this.config.arenaTeamSpawns?.[participant.team][index];
  }

  private isInPit(location:Coordinate3D,dimension:string):boolean {
    return dimension===this.config.dimension&&isInsideBoundingBox(location,this.config.arenaBounds)&&
      (!this.config.arenaFloorSections||this.config.arenaFloorSections.some(section=>isInsideBoundingBox(location,section)));
  }

  private isAtPosition(actual:{location:Coordinate3D;dimension:string}|undefined,location:Coordinate3D):boolean {
    return !!actual&&actual.dimension===this.config.dimension&&
      Math.hypot(actual.location.x-location.x,actual.location.y-location.y,actual.location.z-location.z)<=.25;
  }

  private verifyStagedGroup(match:ColosseumMatch):void {
    const placements=this.groupStaging.get(match.matchId)?.placements;
    if(!placements||placements.size!==match.participants.length) {
      throw new CombatRuntimeError('GROUP_STAGING_INCOMPLETE','The selected roster has not completed group staging');
    }
    for(const player of match.participants) {
      const position=this.env?.getPlayerPosition?.(player.playerId);
      if(placements.get(player.playerId)!==true||player.isEliminated||player.isDisconnected||player.isWithdrawn||
        this.eliminatedFighters.has(player.playerId)||!position||!this.isInPit(position.location,position.dimension)) {
        throw new CombatRuntimeError('GROUP_STAGING_INCOMPLETE','Every selected fighter must be staged in the pit');
      }
    }
  }

  private enforceParticipantBoundary(match:ColosseumMatch,participant:ColosseumParticipant):void {
    const groupCountdown=match.readyProtocol===1&&match.state==='STAGING';
    if(groupCountdown&&this.groupStaging.get(match.matchId)?.placements.get(participant.playerId)!==true)return;
    if(!groupCountdown&&match.kind==='FFA'&&match.state==='STAGING'&&this.stagedFfaPlayers.get(participant.playerId)!==match.matchId)return;
    if(participant.isDisconnected||participant.isEliminated||this.eliminatedFighters.has(participant.playerId)){
      this.unavailableArenaPositions.delete(participant.playerId);return;
    }
    const observed=this.env?.getPlayerPosition?.(participant.playerId);
    if(!observed){
      // Native entity invalidation can precede playerLeave. Allow its bounded
      // callback window instead of fencing every remaining fighter. Attack
      // authorization still requires a fresh attacker position throughout.
      const misses=(this.unavailableArenaPositions.get(participant.playerId)??0)+1;
      this.unavailableArenaPositions.set(participant.playerId,misses);
      if(misses>2)throw new CombatRuntimeError('ARENA_FIGHTER_UNAVAILABLE','Cannot verify a registered fighter location');
      return;
    }
    this.unavailableArenaPositions.delete(participant.playerId);
    if(this.isInPit(observed.location,observed.dimension))return;
    if(!groupCountdown&&(match.kind==='CASUAL'||match.kind==='FFA')){
      // The practice withdrawal keeps its own transaction rules; a throw here
      // (for example a busy or maintenance-fenced gateway) holds only this fighter.
      const updated=this.config.withdrawPractice?.(participant.playerId,'BOUNDARY');
      if(!updated||updated.matchId!==match.matchId||!updated.participants.find(p=>p.playerId===participant.playerId)?.isWithdrawn)throw new CombatRuntimeError('PRACTICE_RETURN_HELD','Casual boundary exit needs a durable inactive participant and protected return');
      this.registerMatch(updated);return;
    }
    const start=this.reviewedStart(match,participant);
    if(!start||this.env?.isSafeArenaSpawn?.(start,this.config.dimension)!==true)throw new CombatRuntimeError('ARENA_RETURN_UNAVAILABLE','Fighter return location is obstructed or unloaded');
    this.env.teleportPlayer(participant.playerId,start,this.config.dimension);
    const returned=this.env.getPlayerPosition?.(participant.playerId);
    if(!this.isAtPosition(returned,start))throw new CombatRuntimeError('ARENA_RETURN_UNVERIFIED','Fighter return could not be verified');
  }

  public canArenaPlayersFight(attackerId:string,targetId:string):boolean {
    const match=this.getPlayerActiveMatch(attackerId),targetMatch=this.getPlayerActiveMatch(targetId);
    if(!match||match.state!=='ACTIVE'||targetMatch?.matchId!==match.matchId)return false;
    const a=getParticipant(match,this.resolveAccountId(attackerId))??getParticipant(match,attackerId);
    const b=getParticipant(match,this.resolveAccountId(targetId))??getParticipant(match,targetId);
    if(!a||!b||a.team===b.team||a.isEliminated||b.isEliminated||a.isDisconnected||b.isDisconnected||
      this.eliminatedFighters.has(a.playerId)||this.eliminatedFighters.has(b.playerId))return false;
    return [attackerId,targetId].every(id=>{
      const p=this.env?.getPlayerPosition?.(id);
      return !!p&&this.classifyZone(p.location,p.dimension)==='ARENA';
    });
  }
  public isLiveArenaFighter(playerId:string):boolean {
    const match=this.getPlayerActiveMatch(playerId);
    if(!match||match.state!=='ACTIVE')return false;
    const participant=getParticipant(match,this.resolveAccountId(playerId))??getParticipant(match,playerId);
    const p=this.env?.getPlayerPosition?.(playerId);
    return !!participant&&!participant.isEliminated&&!participant.isDisconnected&&!this.eliminatedFighters.has(participant.playerId)&&
      !!p&&this.classifyZone(p.location,p.dimension)==='ARENA';
  }

  public startStagingMatch(
    matchId:string,timestamp=Date.now(),preparingIds?:readonly string[],beforeTransport?:(accountId:string)=>void,
  ):ColosseumMatch {
    const match = this.matches.get(matchId);
    if (!match) throw new CombatRuntimeError('MATCH_NOT_FOUND', `Match ${matchId} not registered`);

    if (match.state !== 'QUEUED') {
      throw new CombatRuntimeError('INVALID_MATCH_STATE', `Cannot stage match in state ${match.state}`);
    }
    const groupProtocol=match.readyProtocol===1;
    if(groupProtocol&&preparingIds)throw new CombatRuntimeError('GROUP_STAGING_REQUIRED','Stage the full selected roster together');
    if(groupProtocol&&!this.config.arenaNativeDeaths)throw new CombatRuntimeError('NATIVE_DEATHS_REQUIRED','Group staging requires native arena protections');
    if(preparingIds&&(match.kind!=='FFA'||!preparingIds.length||preparingIds.some(id=>!match.participants.some(p=>p.playerId===id))))throw new CombatRuntimeError('INVALID_FFA_ADMISSION','Only confirmed FFA entrants can stage individually');
    const updated=startStaging(match,timestamp);

    // Atomic pre-validation: validate all participants before updating any state or snapshots
    const capturedSnapshots = new Map<string, ArmorDurabilitySnapshot>();
    for (const p of match.participants) {
      if(preparingIds&&!preparingIds.includes(p.playerId))continue;
      if(p.isEliminated||p.isDisconnected||p.isWithdrawn)continue;
      const val = this.validateArenaEquipment(p.playerId);
      if (!val.qualified) {
        throw new CombatRuntimeError(
          'CUSTODY_ADMISSION_FAILED',
          `Participant ${p.playerId} failed arena custody validation: ${val.reason}`
        );
      }
      if(this.config.allowEquipmentWear)continue;
      if (!this.env?.getArmorDurability) {
        throw new CombatRuntimeError(
          'CUSTODY_ADMISSION_FAILED',
          `Participant ${p.playerId} missing getArmorDurability port`
        );
      }
      const snap = this.env.getArmorDurability(p.playerId);
      if (!snap || typeof snap.timestamp !== 'number' || !Array.isArray(snap.pieces) || snap.playerId !== p.playerId) {
        throw new CombatRuntimeError(
          'CUSTODY_ADMISSION_FAILED',
          `Participant ${p.playerId} failed armor snapshot capture`
        );
      }
      capturedSnapshots.set(p.playerId, deepClone(snap));
    }

    const starts=match.kind==='FFA'?this.config.arenaFfaSpawns:this.config.arenaTeamSpawns;
    if(match.kind==='FFA'&&(!this.config.arenaFfaSpawns||this.config.arenaFfaSpawns.length!==8))throw new CombatRuntimeError('STAGING_LOCATION_UNAVAILABLE','Eight reviewed FFA starts are required');
    const placements=starts?match.participants.filter(p=>!p.isEliminated&&!p.isDisconnected&&!p.isWithdrawn&&(!preparingIds||preparingIds.includes(p.playerId))).map(p=>{
      const location=this.reviewedStart(match,p);
      if(!location||this.env?.isSafeArenaSpawn?.(location,this.config.dimension)!==true)throw new CombatRuntimeError('STAGING_LOCATION_UNAVAILABLE','The reviewed fighter spawn is obstructed or unloaded');
      return {playerId:p.playerId,location};
    }):[];
    if(groupProtocol&&(placements.length!==match.participants.length||
      new Set(placements.map(p=>JSON.stringify([p.location.x,p.location.y,p.location.z]))).size!==placements.length||
      placements.some(p=>!this.isInPit(p.location,this.config.dimension)))) {
      throw new CombatRuntimeError('STAGING_LOCATION_UNAVAILABLE','Provide a distinct reviewed pit start for every selected fighter');
    }
    if(starts&&this.env?.isSafeArenaSpawn?.(this.config.safePlazaSpawn,this.config.dimension)!==true)throw new CombatRuntimeError('STAGING_LOCATION_UNAVAILABLE','Entryway return location is obstructed or unloaded');

    // Commit snapshots only after all participants have succeeded
    for (const [pid, snap] of capturedSnapshots.entries()) {
      this.durabilitySnapshots.set(pid, snap);
    }

    const group=groupProtocol?{
      placements:new Map<string,boolean>(),
      usesReturnJournal:!!beforeTransport,
    }:undefined;
    if(group)this.groupStaging.set(matchId,group);
    this.matches.set(matchId, updated);

    // Suppress all existing active perks for participants upon staging
    if(!group) {
      for (const p of match.participants) {
        if(preparingIds&&!preparingIds.includes(p.playerId))continue;
        if(p.isEliminated||p.isDisconnected||p.isWithdrawn)continue;
        this.suppressAllPerks(p.playerId);
      }
    }

    for(const placement of placements){
      if(group)this.suppressAllPerks(placement.playerId);
      beforeTransport?.(placement.playerId);
      group?.placements.set(placement.playerId,false);
      this.env!.teleportPlayer(placement.playerId,placement.location,this.config.dimension);
      const actual=this.env!.getPlayerPosition?.(placement.playerId);
      if(!this.isAtPosition(actual,placement.location))throw new CombatRuntimeError('STAGING_TELEPORT_UNVERIFIED','Fighter teleport could not be verified');
      if(group)group.placements.set(placement.playerId,true);
      else if(match.kind==='FFA')this.stagedFfaPlayers.set(placement.playerId,matchId);
    }
    return updated;
  }

  public stageFfaEntrant(matchId:string,playerId:string):void {
    const match=this.matches.get(matchId),participant=match?.participants.find(p=>p.playerId===playerId);
    if(!this.config.arenaNativeDeaths||!this.config.allowEquipmentWear||match?.kind!=='FFA'||match.readyProtocol===1||match.state!=='STAGING'||!participant||participant.isEliminated||participant.isDisconnected||participant.isWithdrawn||this.stagedFfaPlayers.get(playerId)===matchId)
      throw new CombatRuntimeError('INVALID_FFA_ADMISSION','FFA entrant is not awaiting staging');
    const location=this.config.arenaFfaSpawns?.[match.participants.findIndex(p=>p.playerId===playerId)];
    if(!this.validateArenaEquipment(playerId).qualified||!location||this.env?.isSafeArenaSpawn?.(location,this.config.dimension)!==true||this.env.isSafeArenaSpawn(this.config.safePlazaSpawn,this.config.dimension)!==true)
      throw new CombatRuntimeError('STAGING_LOCATION_UNAVAILABLE','FFA equipment, start or entryway return is unavailable');
    this.suppressAllPerks(playerId);this.env.teleportPlayer(playerId,location,this.config.dimension);
    const actual=this.env.getPlayerPosition?.(playerId);
    if(!actual||actual.dimension!==this.config.dimension||Math.hypot(actual.location.x-location.x,actual.location.y-location.y,actual.location.z-location.z)>.25)
      throw new CombatRuntimeError('STAGING_TELEPORT_UNVERIFIED','FFA entrant teleport could not be verified');
    this.stagedFfaPlayers.set(playerId,matchId);
  }

  public beginProtectedCountdown(matchId:string,timestamp=Date.now()):ColosseumMatch {
    const match=this.matches.get(matchId);
    if(!match)throw new CombatRuntimeError('MATCH_NOT_FOUND',`Match ${matchId} not registered`);
    this.verifyStagedGroup(match);
    const updated=recordProtectedCountdown(match,timestamp);
    this.matches.set(matchId,updated);
    return updated;
  }

  private cancelBeforeFight(match:ColosseumMatch,reason:string,timestamp:number,disconnectedId?:string):ColosseumMatch {
    const updated=cancelMatch(match,reason,timestamp);
    const group=this.groupStaging.get(match.matchId);
    this.matches.set(match.matchId,updated);
    if(group&&!group.usesReturnJournal) {
      for(const id of group.placements.keys()) {
        if(id===disconnectedId)continue;
        this.enqueueDeferredMutation({
          type:'TELEPORT',targetId:id,location:this.config.safePlazaSpawn,dimension:this.config.dimension,timestamp,
          verifyArenaEntrance:true,
        });
      }
    }
    this.cleanupMatch(match.matchId,timestamp);
    return updated;
  }

  public cancelStagingMatch(matchId: string, reason: string, timestamp = Date.now()): ColosseumMatch {
    const match = this.matches.get(matchId);
    if (!match) throw new CombatRuntimeError('MATCH_NOT_FOUND', `Match ${matchId} not registered`);
    if (match.state !== 'QUEUED' && match.state !== 'STAGING') {
      throw new CombatRuntimeError('INVALID_MATCH_STATE', `Cannot cancel match in state ${match.state}`);
    }
    if(match.readyProtocol===1)return this.cancelBeforeFight(match,reason,timestamp);
    const updated = cancelMatch(match, reason, timestamp);
    this.matches.set(matchId, updated);
    if(this.config.arenaTeamSpawns&&match.kind!=='CASUAL'&&match.kind!=='FFA')for(const p of match.participants)this.enqueueDeferredMutation({type:'TELEPORT',targetId:p.playerId,location:this.config.safePlazaSpawn,dimension:this.config.dimension,timestamp});
    this.cleanupMatch(matchId, timestamp);
    return updated;
  }

  public startCombatMatch(matchId: string, timestamp = Date.now()): ColosseumMatch {
    let match = this.matches.get(matchId);
    if (!match) throw new CombatRuntimeError('MATCH_NOT_FOUND', `Match ${matchId} not registered`);

    if (match.state === 'QUEUED'&&match.readyProtocol!==1) {
      match = this.startStagingMatch(matchId, timestamp);
    }
    if (match.state === 'STAGING') {
      if(match.readyProtocol===1)this.verifyStagedGroup(match);
      // Revalidate current read/write custody qualification and snapshot validity before any ACTIVE statechange; no partialtransition onfail.
      for (const p of match.participants) {
        if(p.isEliminated||p.isDisconnected||p.isWithdrawn)continue;
        if(match.kind==='FFA'&&match.readyProtocol!==1&&this.stagedFfaPlayers.get(p.playerId)!==matchId)throw new CombatRuntimeError('FFA_ADMISSION_PENDING','An FFA entrant has not completed native staging');
        const val = this.validateArenaEquipment(p.playerId);
        if (!val.qualified) {
          throw new CombatRuntimeError(
            'CUSTODY_ADMISSION_FAILED',
            `Participant ${p.playerId} failed active arena custody qualification: ${val.reason}`
          );
        }
        const snap = this.durabilitySnapshots.get(p.playerId);
        if (!this.config.allowEquipmentWear && (!snap || typeof snap.timestamp !== 'number' || !Array.isArray(snap.pieces) || snap.playerId !== p.playerId)) {
          throw new CombatRuntimeError(
            'CUSTODY_ADMISSION_FAILED',
            `Participant ${p.playerId} missing verified armor durability snapshot`
          );
        }
      }
    } else {
      throw new CombatRuntimeError(
        'INVALID_MATCH_STATE',
        `Cannot start combat for match in state ${match.state}`
      );
    }

    const updated = startCombat(match, timestamp);
    this.groupStaging.delete(matchId);
    this.matches.set(matchId, updated);

    // Set everyone to full 20 HP at combat start
    for (const p of match.participants) {
      if (p.isDisconnected||p.isEliminated||p.isWithdrawn) continue;
      this.setPlayerHealth(p.playerId, 20);
      this.enqueueDeferredMutation({
        type: 'RESTORE_HEALTH_SATURATION',
        targetId: p.playerId,
        hp: 20,
        saturation: 20,
        timestamp,
      });
      this.suppressAllPerks(p.playerId);
    }

    return updated;
  }

  public cancelMatch(matchId: string, reason: string, timestamp = Date.now()): ColosseumMatch {
    const match = this.matches.get(matchId);
    if (!match) throw new CombatRuntimeError('MATCH_NOT_FOUND', `Match ${matchId} not registered`);
    if(match.readyProtocol===1&&(match.state==='QUEUED'||match.state==='STAGING'))return this.cancelBeforeFight(match,reason,timestamp);

    const updated = cancelMatch(match, reason, timestamp);
    this.matches.set(matchId, updated);
    this.cleanupMatch(matchId, timestamp);
    return updated;
  }

  // --------------------------------------------------------------------------
  // Disconnect & Reconnect Handling
  // --------------------------------------------------------------------------

  public handlePlayerDisconnect(playerId: string, timestamp = Date.now(), sessionIdentity?: string, externalWildernessConsequence=false): PlayerDisconnectResult {
    const match = this.getPlayerActiveMatch(playerId);
    const wasTagged = this.isCombatTagged(playerId, timestamp);

    // 1. Arena Disconnect Handling
    if (match) {
      const accountId = this.resolveAccountId(playerId);
      const participantId = match.participants.some(p => p.playerId === accountId) ? accountId : playerId;
      if(match.readyProtocol===1&&(match.state==='QUEUED'||match.state==='STAGING')) {
        const cancelled=this.cancelBeforeFight(match,`Player ${playerId} disconnected before combat`,timestamp,participantId);
        return {playerId,inArena:true,wasCombatTagged:wasTagged,match:cancelled};
      }
      if(match.kind==='CASUAL'||match.kind==='FFA'){
        const participant=match.participants.find(p=>p.playerId===participantId);
        if(!participant)throw new CombatRuntimeError('PLAYER_NOT_FOUND','Casual disconnect has no admitted participant');
        if(participant.isEliminated||participant.isWithdrawn||participant.isDisconnected||!['QUEUED','STAGING','ACTIVE'].includes(match.state))return {playerId,inArena:true,wasCombatTagged:wasTagged,match};
        const updated=this.config.withdrawPractice?.(participantId,'DISCONNECT');
        if(!updated||updated.matchId!==match.matchId||!updated.participants.find(p=>p.playerId===participantId)?.isWithdrawn)throw new CombatRuntimeError('PRACTICE_RETURN_HELD','Casual disconnect needs a durable safe return');
        this.registerMatch(updated);this.clearCombatTag(playerId);this.clearCombatTag(accountId);
        return {playerId,inArena:true,wasCombatTagged:wasTagged,match:updated};
      }
      if (match.state === 'ACTIVE') {
        const confirmedDeath = [...this.pendingArenaDeaths.values()].find(pending =>
          pending.matchId === match.matchId && pending.players.has(participantId));
        const updated = recordDisconnect(match, participantId, timestamp, confirmedDeath?.timestamp);
        this.matches.set(match.matchId, updated);
        this.eliminatedFighters.add(participantId);
        this.eliminatedFighters.add(playerId);

        const restorationId = `plz_${playerId}_${timestamp}`;
        const plazaRecord: PlazaRestorationRecord = deepFreeze({
          restorationId,
          playerId,
          timestamp,
          pending: true,
        });
        if (!this.pendingPlazaRestorations.has(playerId)) this.pendingPlazaRestorations.set(playerId, { ...plazaRecord, sessionIdentity });

        // If match reached GG as a result of disconnect
        if (updated.state === 'GG') {
          this.handleGGTransition(updated, timestamp);
        }

        return {
          playerId,
          inArena: true,
          wasCombatTagged: wasTagged,
          match: updated,
        };
      } else if (match.state === 'QUEUED' || match.state === 'STAGING') {
        // Disconnect before combat cancels match with 100% full refund
        const updated = cancelMatch(match, `Player ${playerId} disconnected before combat`, timestamp);
        this.matches.set(match.matchId, updated);
        this.cleanupMatch(match.matchId, timestamp);
        return {
          playerId,
          inArena: true,
          wasCombatTagged: wasTagged,
          match: updated,
        };
      } else {
        // Disconnect during GG or SETTLED
        const restorationId = `plz_${playerId}_${timestamp}`;
        const plazaRecord: PlazaRestorationRecord = deepFreeze({
          restorationId,
          playerId,
          timestamp,
          pending: true,
        });
        if (!this.pendingPlazaRestorations.has(playerId)) this.pendingPlazaRestorations.set(playerId, { ...plazaRecord, sessionIdentity });
        return {
          playerId,
          inArena: true,
          wasCombatTagged: wasTagged,
          match,
        };
      }
    }

    // 2. Wilderness Tagged Disconnect Handling
    if(wasTagged&&externalWildernessConsequence){
      // The qualified shared-root receiver owns this departure. Do not create
      // a second legacy penalty or reset a streak before shutdown cancellation.
      const accountId=this.resolveAccountId(playerId);
      this.clearCombatTag(playerId);if(accountId!==playerId)this.clearCombatTag(accountId);
      return {playerId,inArena:false,wasCombatTagged:true};
    }
    if (wasTagged) {
      const accountId = this.resolveAccountId(playerId);
      const streakState = this.getStreakState(accountId);
      const streakReset = processStreakReset(streakState, 'TAGGED_DISCONNECT_EXECUTION');
      this.setStreakState(accountId, streakReset.newState);
      const tag = this.getCombatTag(playerId, timestamp) ?? this.getCombatTag(accountId, timestamp);
      this.clearCombatTag(playerId);
      if (accountId !== playerId) this.clearCombatTag(accountId);

      const existingEvidence = this.combatLogEvidences.get(accountId) ?? this.combatLogEvidences.get(playerId);
      if (existingEvidence && (existingEvidence.pendingGrave || existingEvidence.pendingSettlement)) {
        // Repeated tagged disconnect cannot overwrite unacked consequence; preserve original settlementId!
        this.enqueueDeferredMutation({
          type: 'BROADCAST_MESSAGE',
          message: `§c[COMBAT LOG] ${streakState.displayName || accountId} disconnected while combat tagged! Combat log penalty applied.`,
          timestamp,
        });

        return {
          playerId,
          inArena: false,
          wasCombatTagged: true,
          streakReset,
          evidence: deepClone(existingEvidence),
        };
      }

      const settlementId = `clog_${accountId}_${timestamp}`;
      const evidence: CombatLoggingKillEvidence = deepFreeze({
        settlementId,
        sessionIdentity,
        victimAccountId: accountId,
        victimDisplayName: streakState.displayName || accountId,
        attackerAccountId: tag?.opponentId ? this.resolveAccountId(tag.opponentId) : undefined,
        timestamp,
        streakReset,
        pendingGrave: true,
        pendingSettlement: true,
      });

      this.combatLogEvidences.set(accountId, evidence);

      this.enqueueDeferredMutation({
        type: 'BROADCAST_MESSAGE',
        message: `§c[COMBAT LOG] ${streakState.displayName || accountId} disconnected while combat tagged! Combat log penalty applied.`,
        timestamp,
      });

      return {
        playerId,
        inArena: false,
        wasCombatTagged: true,
        streakReset,
        evidence: deepClone(evidence),
      };
    }

    return {
      playerId,
      inArena: false,
      wasCombatTagged: false,
    };
  }

  public handlePlayerReconnect(playerId: string): PlayerReconnectResult {
    const plazaRecord = this.pendingPlazaRestorations.get(playerId);
    const isPlazaRecovery = Boolean(plazaRecord && plazaRecord.pending);
    const combatLogEvidence = this.combatLogEvidences.get(this.resolveAccountId(playerId));

    // Lookup only. The lifecycle consumer verifies native effects before acknowledging.

    // DO NOT DELETE combatLogEvidence on lookup!
    // combatLogExecuted is strictly true ONLY when evidence exists and neither pendingGrave nor pendingSettlement remains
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
      evidence: combatLogEvidence ? deepClone(combatLogEvidence) : undefined,
    };
  }

  // --------------------------------------------------------------------------
  // Pre-Hurt Event Handling (Zero-Loss & Phoenix Interception)
  // --------------------------------------------------------------------------

  private resolveTick(event: CombatPreHurtEvent, timestamp: number): number {
    if (event.resolutionTick !== undefined) {
      if (
        typeof event.resolutionTick !== 'number' ||
        !Number.isSafeInteger(event.resolutionTick) ||
        event.resolutionTick < 0
      ) {
        throw new CombatRuntimeError(
          'INVALID_RESOLUTION_TICK',
          `resolutionTick must be a safe non-negative integer, got: ${String(event.resolutionTick)}`
        );
      }
      return event.resolutionTick;
    }
    if (typeof timestamp !== 'number' || !Number.isSafeInteger(timestamp) || timestamp < 0) {
      throw new CombatRuntimeError(
        'INVALID_RESOLUTION_TICK',
        `timestamp must be a safe non-negative integer, got: ${String(timestamp)}`
      );
    }
    return timestamp;
  }

  private recordKnockoutHistory(playerId: string, team: string, matchId: string, tick: number): void {
    let history = this.recentKnockoutsByMatch.get(matchId);
    if (!history) {
      history = [];
      this.recentKnockoutsByMatch.set(matchId, history);
    }
    // Prune records older than the current tick for this match
    const pruned = history.filter(k => k.tick === tick);
    pruned.push({ playerId, team, matchId, tick });
    if (pruned.length > 32) {
      pruned.splice(0, pruned.length - 32);
    }
    this.recentKnockoutsByMatch.set(matchId, pruned);
  }

  public handleEntityHurtBefore(event: CombatPreHurtEvent, timestamp = Date.now(), testStreak?:PlayerStreakState, testing=false): CombatHurtResult {
    const hurtId = event.hurtEntityId;
    const zone = this.classifyZone(event.hurtLocation, event.hurtDimension);
    const tick = this.resolveTick(event, timestamp);

    if(this.config.arenaNativeDeaths){
      const match=this.getPlayerActiveMatch(hurtId),attackerId=event.damageSource.damagingEntityId;
      const attackerMatch=attackerId?this.getPlayerActiveMatch(attackerId):undefined;
      const attackerPosition=attackerId?this.env?.getPlayerPosition?.(attackerId):undefined;
      const attackerInside=attackerPosition&&this.classifyZone(attackerPosition.location,attackerPosition.dimension)==='ARENA';
      const staged=(candidate:ColosseumMatch|undefined)=>!!candidate&&['STAGING','ACTIVE','GG'].includes(candidate.state);
      if(zone==='ARENA'||staged(match)||attackerInside||staged(attackerMatch)){
        const cancel=(action:CombatHurtActionType):CombatHurtResult=>{event.cancel=true;return {action,cancelled:true,match};};
        if(zone!=='ARENA'||!match||match.state!=='ACTIVE')return cancel('ARENA_OUTSIDER_CANCELLED');
        const target=getParticipant(match,this.resolveAccountId(hurtId))??getParticipant(match,hurtId);
        if(!target||target.isEliminated||target.isDisconnected||this.eliminatedFighters.has(target.playerId))return cancel('ARENA_ELIMINATED_CANCELLED');
        // Approved crowd participation: native Instant Harming reports magic
        // attributed to its player thrower, with no damagingProjectile. Weakness
        // has no hurt event; poison ticks are magic with no attacker. Ordinary
        // player attacks/projectiles still go through the opponent checks below.
        if(event.damageSource.cause==='magic')return {action:'ARENA_NATIVE_DAMAGE',cancelled:false,match};
        if((event.damageSource.isProjectile||event.damageSource.cause==='projectile')&&!attackerId)return cancel('ARENA_OUTSIDER_CANCELLED');
        if(attackerId){
          if(!attackerInside||attackerMatch?.matchId!==match.matchId)return cancel('ARENA_OUTSIDER_CANCELLED');
          const attacker=getParticipant(match,this.resolveAccountId(attackerId))??getParticipant(match,attackerId);
          if(!attacker||attacker.isEliminated||attacker.isDisconnected||this.eliminatedFighters.has(attacker.playerId))return cancel('ARENA_ELIMINATED_CANCELLED');
          if(attacker.team===target.team)return cancel('ARENA_FRIENDLY_FIRE_CANCELLED');
        }
        // No projected-health inference, healing, armor writes or Phoenix here.
        // Vanilla armor, absorption and Totems decide whether a death occurs.
        return {action:'ARENA_NATIVE_DAMAGE',cancelled:false,match};
      }
    }

    // ========================================================================
    // 1. PLAZA_SAFE: Safe zone around bank and plaza. No combat damage allowed.
    // ========================================================================
    if (zone === 'PLAZA_SAFE') {
      const attackerId = event.damageSource.damagingEntityId;
      if (this.config.isBountyCombatAllowed?.(hurtId, attackerId)) {
        return {
          action: 'WILDERNESS_STANDARD_HIT',
          cancelled: false,
        };
      }
      event.cancel = true;
      return {
        action: 'PLAZA_SAFE_CANCELLED',
        cancelled: true,
      };
    }

    const match = this.getPlayerActiveMatch(hurtId);

    // ========================================================================
    // 2. ARENA: Colosseum fighting pit. Controlled gladiatorial combat.
    // ========================================================================
    if (zone === 'ARENA') {
      // If player is not registered in an active arena match, combat is prohibited
      if (!match) {
        event.cancel = true;
        return { action: 'ARENA_OUTSIDER_CANCELLED', cancelled: true };
      }

      // Check cross-zone attacker
      const attackerId = event.damageSource.damagingEntityId;
      if (attackerId) {
        const attackerMatch = this.getPlayerActiveMatch(attackerId);
        if (!attackerMatch || attackerMatch.matchId !== match.matchId) {
          event.cancel = true;
          return { action: 'ARENA_OUTSIDER_CANCELLED', cancelled: true };
        }

        // Friendly fire protection in 2v2
        const hurtAccount = this.resolveAccountId(hurtId);
        const hurtPart = getParticipant(match, hurtAccount) ?? getParticipant(match, hurtId);
        const attackerAccount = attackerId ? this.resolveAccountId(attackerId) : undefined;
        const attackerPart = attackerAccount ? (getParticipant(match, attackerAccount) ?? getParticipant(match, attackerId!)) : undefined;
        if (hurtPart && attackerPart && hurtPart.team === attackerPart.team) {
          event.cancel = true;
          return { action: 'ARENA_FRIENDLY_FIRE_CANCELLED', cancelled: true, match };
        }

        const matchHistory = this.recentKnockoutsByMatch.get(match.matchId) ?? [];

        // Eliminated or disconnected attacker cannot deal damage UNLESS knocked out in the exact same tick
        const attackerParticipantId = attackerPart?.playerId ?? attackerId;
        if (attackerPart?.isEliminated || attackerPart?.isDisconnected || this.eliminatedFighters.has(attackerId) || this.eliminatedFighters.has(attackerParticipantId)) {
          const isAttackerRecentInSameTick = matchHistory.some(
            k => (k.playerId === attackerId || k.playerId === attackerParticipantId) && k.tick === tick
          );
          if (!isAttackerRecentInSameTick) {
            event.cancel = true;
            return { action: 'ARENA_ELIMINATED_CANCELLED', cancelled: true, match };
          }
        }
      }

      // Eliminated or disconnected hurt entity cannot receive damage
      const hurtAccount = this.resolveAccountId(hurtId);
      const hurtPart = getParticipant(match, hurtAccount) ?? getParticipant(match, hurtId);
      const hurtParticipantId = hurtPart?.playerId ?? hurtId;
      if (hurtPart?.isEliminated || hurtPart?.isDisconnected || this.eliminatedFighters.has(hurtId) || this.eliminatedFighters.has(hurtParticipantId)) {
        event.cancel = true;
        return { action: 'ARENA_ELIMINATED_CANCELLED', cancelled: true, match };
      }

      // In SETTLED: all damage cancelled
      if (match.state === 'SETTLED') {
        event.cancel = true;
        return { action: 'ARENA_GG_PHASE_CANCELLED', cancelled: true, match };
      }

      // In GG celebration phase: ALL non-lethal hits are strictly cancelled!
      if (match.state === 'GG') {
        const { currentValue: currentHp } = this.getPlayerHealth(hurtId);
        const isLethal = projectedHealthAfterHit(event,currentHp)<=0;
        if (!isLethal) {
          event.cancel = true;
          return { action: 'ARENA_GG_PHASE_CANCELLED', cancelled: true, match };
        }

        const matchHistory = this.recentKnockoutsByMatch.get(match.matchId) ?? [];

        // For lethal hit in GG: only eligible if match is not already DRAW, hit is in same tick as GG transition,
        // and attacker was eliminated in this same tick.
        const ggTick = this.matchGGTransitionTick.get(match.matchId);
        const isSameTickGG = ggTick !== undefined && ggTick === tick;
        const isAttackerSimultaneous = Boolean(
          attackerId &&
          matchHistory.some(k => k.playerId === attackerId && k.tick === tick)
        );

        if (match.outcome === 'DRAW' || !isSameTickGG || !isAttackerSimultaneous) {
          event.cancel = true;
          return { action: 'ARENA_GG_PHASE_CANCELLED', cancelled: true, match };
        }

        // Eligible simultaneous final hit: eliminate hurtId and evaluate both teams' survivors
        event.cancel = true;
        this.recordKnockoutHistory(hurtId, hurtPart?.team ?? 'unknown', match.matchId, tick);
        this.eliminatedFighters.add(hurtId);

        const updatedParticipants = match.participants.map(p => {
          if (p.playerId === hurtId || p.playerId === hurtParticipantId) {
            return { ...p, isEliminated: true, eliminatedAt: timestamp };
          }
          return p;
        });

        const teamASurvivors = updatedParticipants.filter(p => p.team === 'team_a' && !p.isEliminated && !p.isDisconnected);
        const teamBSurvivors = updatedParticipants.filter(p => p.team === 'team_b' && !p.isEliminated && !p.isDisconnected);

        let updatedOutcome: MatchOutcome | undefined = match.outcome;
        if (teamASurvivors.length === 0 && teamBSurvivors.length === 0) {
          // Mutual final elimination: BOTH teams have 0 surviving fighters!
          updatedOutcome = 'DRAW';
        } else if (teamASurvivors.length === 0 && teamBSurvivors.length > 0) {
          updatedOutcome = 'team_b';
        } else if (teamBSurvivors.length === 0 && teamASurvivors.length > 0) {
          updatedOutcome = 'team_a';
        }

        const updatedMatch: ColosseumMatch = Object.freeze({
          ...match,
          participants: updatedParticipants,
          outcome: updatedOutcome,
        });
        this.matches.set(match.matchId, updatedMatch);

        // Queue deferred health restoration (20 HP) and saturation to eliminated fighter
        this.setPlayerHealth(hurtId, 20);
        this.enqueueDeferredMutation({
          type: 'RESTORE_HEALTH_SATURATION',
          targetId: hurtId,
          hp: 20,
          saturation: 20,
          timestamp,
        });

        return {
          action: updatedOutcome === 'DRAW' ? 'ARENA_SIMULTANEOUS_KO' : 'ARENA_ZERO_LOSS_KO',
          cancelled: true,
          match: updatedMatch,
          deferredMutations: [...this.deferredMutations],
        };
      }

      // During STAGING or QUEUED, damage is prohibited
      if (match.state !== 'ACTIVE') {
        event.cancel = true;
        return { action: 'ARENA_OUTSIDER_CANCELLED', cancelled: true, match };
      }

      // Check Lethal Damage for Zero-Loss KO Interception with authoritative live health
      const { currentValue: currentHp } = this.getPlayerHealth(hurtId);
      const isLethal = projectedHealthAfterHit(event,currentHp)<=0;

      if (isLethal) {
        // ZERO-LOSS KO INTERCEPTION
        event.cancel = true; // Lethal damage cancelled! No vanilla death, no grave, no item drop!

        this.recordKnockoutHistory(hurtParticipantId, hurtPart?.team ?? 'unknown', match.matchId, tick);
        this.eliminatedFighters.add(hurtId);
        this.eliminatedFighters.add(hurtParticipantId);
        if (hurtAccount) this.eliminatedFighters.add(hurtAccount);

        const tempMatch = recordKnockout(match, hurtParticipantId, timestamp);

        // Check if both teams have zero surviving fighters
        const teamASurvivors = tempMatch.participants.filter(p => p.team === 'team_a' && !p.isEliminated && !p.isDisconnected);
        const teamBSurvivors = tempMatch.participants.filter(p => p.team === 'team_b' && !p.isEliminated && !p.isDisconnected);

        let updatedMatch: ColosseumMatch;
        if (teamASurvivors.length === 0 && teamBSurvivors.length === 0) {
          updatedMatch = Object.freeze({
            ...tempMatch,
            outcome: 'DRAW' as MatchOutcome,
          });
        } else {
          updatedMatch = tempMatch;
        }

        if (updatedMatch.state === 'GG') {
          this.matchGGTransitionTick.set(match.matchId, tick);
        }

        this.matches.set(match.matchId, updatedMatch);

        // Queue deferred health restoration (20 HP) and saturation to eliminated fighter
        this.setPlayerHealth(hurtId, 20);
        this.enqueueDeferredMutation({
          type: 'RESTORE_HEALTH_SATURATION',
          targetId: hurtId,
          hp: 20,
          saturation: 20,
          timestamp,
        });

        // Move to spectator position if 2v2 match continues
        if (updatedMatch.state === 'ACTIVE') {
          this.enqueueDeferredMutation({
            type: 'TELEPORT',
            targetId: hurtId,
            location: this.config.arenaSpectatorSpawn,
            dimension: this.config.dimension,
            timestamp,
          });
          this.enqueueDeferredMutation({
            type: 'SEND_MESSAGE',
            targetId: hurtId,
            message: '§e[COLOSSEUM] You have been knocked out! Spectating teammate...',
            timestamp,
          });
        } else if (updatedMatch.state === 'GG') {
          // Final knockout reached! Match transitions to GG celebration phase
          this.handleGGTransition(updatedMatch, timestamp);
        }

        return {
          action: updatedMatch.outcome === 'DRAW' ? 'ARENA_SIMULTANEOUS_KO' : 'ARENA_ZERO_LOSS_KO',
          cancelled: true,
          match: updatedMatch,
          deferredMutations: [...this.deferredMutations],
        };
      } else {
        // Non-lethal damage in arena
        const newHp = Math.max(1, projectedHealthAfterHit(event,currentHp));
        this.setPlayerHealth(hurtId, newHp);

        // Ensure zero armor durability loss by restoring degradation in writable phase
        this.enqueueDeferredMutation({
          type: 'RESTORE_ARMOR_DURABILITY',
          targetId: hurtId,
          timestamp,
        });

        return {
          action: 'ARENA_NON_LETHAL',
          cancelled: false,
          match,
          deferredMutations: [...this.deferredMutations],
        };
      }
    }

    // ========================================================================
    // 3. WILDERNESS: Standard open world outside protected zones.
    // ========================================================================
    if(event.absorptionUnresolved===true){
      // Approved policy: vanilla owns red/golden-heart and Totem resolution
      // while Absorption is active. Do not guess lethality, spend Phoenix,
      // mutate health, or reset the streak before an actual death callback.
      const attackerId=event.damageSource.damagingEntityId;
      if(!testing&&attackerId&&attackerId!==hurtId){
        this.applyCombatTag(hurtId,attackerId,timestamp);
        this.applyCombatTag(attackerId,hurtId,timestamp);
      }
      return {action:'WILDERNESS_STANDARD_HIT',cancelled:false};
    }
    const { currentValue: currentHp } = this.getPlayerHealth(hurtId);
    const isLethal = projectedHealthAfterHit(event,currentHp)<=0;

    if (isLethal) {
      const streakState = testStreak??this.getStreakState(hurtId);

      // Vanilla resolves a held totem after this callback. Preserve the entire
      // streak and Phoenix charge; an actual later death is handled by entityDie.
      if(event.heldTotem===true)return {action:'WILDERNESS_STANDARD_HIT',cancelled:false,deferredMutations:[...this.deferredMutations]};

      // Check Phoenix Defiance fatal-hit interception
      if (event.phoenixAuthorized!==false&&canTriggerPhoenix(streakState, false)) {
        const phoenixResult = processPhoenixLifeline(streakState, false);
        if (phoenixResult.triggered) {
          event.cancel = true; // Intercept lethal damage!
          if(!testStreak)this.setStreakState(hurtId, phoenixResult.updatedState);

          // Restore 8 HP (4 hearts)
          const newHp = Math.min(this.getPlayerHealth(hurtId).effectiveMax, PHOENIX_HP_RESTORED);
          this.setPlayerHealth(hurtId, newHp);
          this.enqueueDeferredMutation({
            type: 'RESTORE_HEALTH_SATURATION',
            targetId: hurtId,
            hp: newHp,
            timestamp,
          });

          // Speed II for 4 seconds (amplifier 1)
          this.enqueueDeferredMutation({
            type: 'APPLY_EFFECT',
            targetId: hurtId,
            effectName: 'speed',
            durationTicks: Math.round(PHOENIX_SPEED_DURATION_SECONDS * 20),
            amplifier: PHOENIX_SPEED_LEVEL - 1,
            timestamp,
          });

          // Temple gong sound & push enemies ~5 blocks away
          this.enqueueDeferredMutation({
            type: 'PLAY_SOUND',
            targetId: hurtId,
            soundName: PHOENIX_SOUND_CUE,
            timestamp,
          });
          if (event.damageSource.damagingEntityId) {
            this.enqueueDeferredMutation({
              type: 'APPLY_KNOCKBACK',
              targetId: event.damageSource.damagingEntityId,
              location: event.hurtLocation,
              knockbackStrength: PHOENIX_KNOCKBACK_BLOCKS,
              timestamp,
            });
          }

          // Broadcast announcement
          this.enqueueDeferredMutation({
            type: 'BROADCAST_MESSAGE',
            message: formatPhoenixAnnouncement(streakState.displayName || hurtId),
            timestamp,
          });

          return {
            action: 'WILDERNESS_PHOENIX_INTERCEPTED',
            cancelled: true,
            phoenixResult,
            deferredMutations: [...this.deferredMutations],
          };
        }
      }

      // Unmitigated wilderness lethal hit -> death
      const isPvp = Boolean(event.damageSource.damagingEntityId);
      const cause: StreakResetCause = isPvp ? 'WILDERNESS_PVP_DEATH' : 'WILDERNESS_PVE_DEATH';
      const streakReset = processStreakReset(streakState, cause);
      if(!testing){this.setStreakState(hurtId, streakReset.newState);this.clearCombatTag(hurtId);}

      return {
        action: 'WILDERNESS_LETHAL_HIT',
        cancelled: false,
        streakReset,
      };
    }

    // Non-lethal wilderness hit
    const newHp = Math.max(1, projectedHealthAfterHit(event,currentHp));
    this.setPlayerHealth(hurtId, newHp);

    const attackerId = event.damageSource.damagingEntityId;
    if (!testing && attackerId && attackerId !== hurtId) {
      this.applyCombatTag(hurtId, attackerId, timestamp);
      this.applyCombatTag(attackerId, hurtId, timestamp);
    }

    return {
      action: 'WILDERNESS_STANDARD_HIT',
      cancelled: false,
    };
  }

  // --------------------------------------------------------------------------
  // Melee Attack & Streak Powers Application
  // --------------------------------------------------------------------------

  public handlePlayerMeleeAttack(event: PlayerMeleeAttackEvent, timestamp = Date.now(), testTier?:number, testing=false): MeleeAttackResult {
    const attackerZone = this.classifyZone(event.attackerLocation, event.dimension);
    const targetZone = this.classifyZone(event.targetLocation, event.dimension);

    // Plaza safe check
    if ((attackerZone === 'PLAZA_SAFE' || targetZone === 'PLAZA_SAFE')&&!this.config.isBountyCombatAllowed?.(event.targetId,event.attackerId)) {
      return {allowed:false,inArena:false,hitEffects:evaluateMeleeHit(0,false,false),combatTagged:false};
    }

    // Arena check
    if (attackerZone === 'ARENA' || targetZone === 'ARENA') {
      const match = this.getPlayerActiveMatch(event.attackerId);
      if (!match || match.state !== 'ACTIVE') {
        return {
          allowed: false,
          inArena: true,
          hitEffects: evaluateMeleeHit(0, true, false),
          combatTagged: false,
        };
      }

      // Check friendly fire
      const attackerAccount = this.resolveAccountId(event.attackerId);
      const targetAccount = this.resolveAccountId(event.targetId);
      const pAttacker = getParticipant(match, attackerAccount) ?? getParticipant(match, event.attackerId);
      const pTarget = getParticipant(match, targetAccount) ?? getParticipant(match, event.targetId);
      if (pAttacker && pTarget && pAttacker.team === pTarget.team) {
        return {
          allowed: false,
          inArena: true,
          hitEffects: evaluateMeleeHit(0, true, false),
          combatTagged: false,
        };
      }

      // In Arena: STRICT PERK SUPPRESSION!
      const hitEffects = evaluateMeleeHit(this.getStreakState(event.attackerId).currentStreak, true, event.isJumpCrit);
      return {
        allowed: true,
        inArena: true,
        hitEffects,
        combatTagged: false,
      };
    }

    // Wilderness hit
    const attackerStreak = testTier??this.getStreakState(event.attackerId).currentStreak;
    const hitEffects = evaluateMeleeHit(attackerStreak, false, event.isJumpCrit);

    // Apply Flame Strikes (2.5s ignition)
    if (hitEffects.igniteEnemies && hitEffects.igniteDurationSeconds > 0) {
      this.env?.setOnFire(event.targetId, hitEffects.igniteDurationSeconds);
    }

    // Apply Thunderclap Crits (2s Slowness I)
    if (hitEffects.inflictSlowness && hitEffects.slownessDurationSeconds > 0) {
      const durationTicks = Math.round(hitEffects.slownessDurationSeconds * 20);
      this.env?.applyEffect(event.targetId, 'slowness', durationTicks, hitEffects.slownessLevel - 1);
    }

    if(!testing){
      this.applyCombatTag(event.attackerId, event.targetId, timestamp);
      this.applyCombatTag(event.targetId, event.attackerId, timestamp);
    }
    return {allowed:true,inArena:false,hitEffects,combatTagged:!testing};
  }

  // --------------------------------------------------------------------------
  // Simultaneous Knockout Handling
  // --------------------------------------------------------------------------

  public handleConfirmedArenaDeath(playerId:string,tick:number,timestamp=Date.now()):boolean {
    if(!this.config.arenaNativeDeaths)return false;
    const match=this.getPlayerActiveMatch(playerId);
    if(!match)return false;
    if(!Number.isSafeInteger(tick)||tick<0)throw new CombatRuntimeError('INVALID_RESOLUTION_TICK','Invalid native death tick');
    if(match.state!=='ACTIVE')return true;
    const participant=getParticipant(match,this.resolveAccountId(playerId))??getParticipant(match,playerId);
    if(!participant||participant.isEliminated||participant.isDisconnected)return true;
    const key=`${match.matchId}:${tick}`;
    let pending=this.pendingArenaDeaths.get(key);
    if(!pending){pending={matchId:match.matchId,tick,timestamp,players:new Set()};this.pendingArenaDeaths.set(key,pending);}
    pending.players.add(participant.playerId);
    this.eliminatedFighters.add(participant.playerId);
    this.eliminatedFighters.add(playerId);
    return true;
  }

  public flushConfirmedArenaDeaths():void {
    for(const [key,pending] of [...this.pendingArenaDeaths].sort((a,b)=>a[1].tick-b[1].tick)){
      const match=this.matches.get(pending.matchId);
      if(match?.state==='ACTIVE'){
        const players=[...pending.players].filter(id=>{const p=getParticipant(match,id);return p&&!p.isEliminated&&!p.isDisconnected;});
        if(players.length){
          const updated=recordSimultaneousKnockout(match,players,pending.timestamp);
          this.matches.set(match.matchId,updated);
          if(updated.state==='GG')this.handleGGTransition(updated,pending.timestamp);
        }
      }
      this.pendingArenaDeaths.delete(key);
    }
  }
  public pendingArenaResults():readonly ColosseumMatch[]{return [...this.unacknowledgedArenaResults.values()];}
  public acknowledgeArenaResult(matchId:string):void {this.unacknowledgedArenaResults.delete(matchId);}


  public handleSimultaneousKnockout(
    matchId: string,
    playerIds: readonly string[],
    timestamp = Date.now()
  ): ColosseumMatch {
    const match = this.matches.get(matchId);
    if (!match) throw new CombatRuntimeError('MATCH_NOT_FOUND', `Match ${matchId} not registered`);

    const updated = recordSimultaneousKnockout(match, playerIds, timestamp);
    this.matches.set(matchId, updated);

    for (const pid of playerIds) {
      this.eliminatedFighters.add(pid);
      this.setPlayerHealth(pid, 20);
      this.enqueueDeferredMutation({
        type: 'RESTORE_HEALTH_SATURATION',
        targetId: pid,
        hp: 20,
        saturation: 20,
        timestamp,
      });
    }

    if (updated.state === 'GG') {
      this.handleGGTransition(updated, timestamp);
    }

    return updated;
  }

  // --------------------------------------------------------------------------
  // Passive Buffs Management & Arena Suppression
  // --------------------------------------------------------------------------

  public applyWildernessPassiveBuffs(playerId: string): void {
    const streak = this.getStreakState(playerId).currentStreak;
    const powers = evaluateEffectivePowers(streak, false);

    if (powers.speedBuffLevel > 0) {
      // Refresh passive Speed (Speed II from 5 kills)
      this.env?.applyEffect(playerId, 'speed', 600, powers.speedBuffLevel - 1);
    }
    if (powers.hasNightVision) {
      // Refresh passive Night Vision
      this.env?.applyEffect(playerId, 'night_vision', 600, 0);
    }
    const strength = passiveStrengthLevel(streak, false);
    if (strength > 0) {
      // Refresh passive Strength I from 7 kills
      this.env?.applyEffect(playerId, 'strength', 600, strength - 1);
    }
  }

  public suppressAllPerks(playerId: string): void {
    // Arena removes only our leased power effects through the production port.
    // External potion/beacon/addon effects do not become ours by sharing a type.
    this.env?.removeEffect(playerId, 'speed');
    this.env?.removeEffect(playerId, 'night_vision');
    this.env?.removeEffect(playerId, 'strength');
    this.env?.removeEffect(playerId, 'slowness');
    this.env?.removeEffect(playerId, 'absorption');
  }

  // --------------------------------------------------------------------------
  // Combat Tagging
  // --------------------------------------------------------------------------

  public applyCombatTag(playerId: string, opponentId?: string, timestamp = Date.now()): CombatTagRecord {
    const record: CombatTagRecord = {
      playerId,
      opponentId,
      taggedAt: timestamp,
      expiresAt: timestamp + this.config.combatTagDurationMs,
    };
    this.combatTags.set(playerId, record);
    return record;
  }

  public isCombatTagged(playerId: string, timestamp = Date.now()): boolean {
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

  public getCombatTag(playerId: string, timestamp = Date.now()): CombatTagRecord | undefined {
    let tag = this.combatTags.get(playerId);
    if (!tag) {
      const acc = this.resolveAccountId(playerId);
      if (acc && acc !== playerId) tag = this.combatTags.get(acc);
      if (!tag) {
        const ent = this.resolveEntityId(playerId);
        if (ent && ent !== playerId) tag = this.combatTags.get(ent);
      }
    }
    if (!tag) return undefined;
    if (timestamp >= tag.expiresAt) {
      this.combatTags.delete(playerId);
      return undefined;
    }
    return tag;
  }

  public clearCombatTag(playerId: string): void {
    this.combatTags.delete(playerId);
  }

  // --------------------------------------------------------------------------
  // GG Transition & Settlement
  // --------------------------------------------------------------------------

  private handleGGTransition(match: ColosseumMatch, timestamp: number): void {
    if(this.config.arenaNativeDeaths)this.unacknowledgedArenaResults.set(match.matchId,match);
    // 1. All fighters restored to full health (20 HP) and full saturation queued
    for (const p of match.participants) {
      if (p.isDisconnected) continue;
      if(this.config.arenaNativeDeaths)continue;
      this.setPlayerHealth(p.playerId, 20);
      this.enqueueDeferredMutation({
        type: 'RESTORE_HEALTH_SATURATION',
        targetId: p.playerId,
        hp: 20,
        saturation: 20,
        timestamp,
      });
      this.enqueueDeferredMutation({
        type: 'RESTORE_ARMOR_DURABILITY',
        targetId: p.playerId,
        timestamp,
      });
    }

    // 2. Broadcast GG celebration message queued
    let announcement = `§6[COLOSSEUM] Match concluded! Outcome: ${match.outcome}. 6-second handshake celebration.`;
    if (match.outcome === 'DRAW') {
      announcement = '§e[COLOSSEUM] Match ended in a DRAW! Full refunds returned to all gladiators.';
    }
    this.enqueueDeferredMutation({
      type: 'BROADCAST_MESSAGE',
      message: announcement,
      timestamp,
    });
  }

  public settleGGMatch(matchId: string, timestamp = Date.now()): ColosseumMatch {
    const match = this.matches.get(matchId);
    if (!match) throw new CombatRuntimeError('MATCH_NOT_FOUND', `Match ${matchId} not registered`);

    const settled = settleMatch(match, timestamp);
    this.matches.set(matchId, settled);

    // Teleport connected participants back to designated safe plaza spawn point
    for (const p of settled.participants) {
      if(settled.kind==='CASUAL'||settled.kind==='FFA')continue; // Shared-root return journal owns verified entry-vitals restoration.
      if (!p.isDisconnected) {
        if(this.config.arenaNativeDeaths&&p.isEliminated)continue;
        this.enqueueDeferredMutation({
          type: 'TELEPORT',
          targetId: p.playerId,
          location: this.config.safePlazaSpawn,
          dimension: this.config.dimension,
          timestamp,
        });
        this.setPlayerHealth(p.playerId, 20);
        this.enqueueDeferredMutation({
          type: 'RESTORE_HEALTH_SATURATION',
          targetId: p.playerId,
          hp: 20,
          saturation: 20,
          timestamp,
        });
        this.enqueueDeferredMutation({
          type: 'RESTORE_ARMOR_DURABILITY',
          targetId: p.playerId,
          timestamp,
        });
      }
    }

    this.cleanupMatch(matchId, timestamp);
    return settled;
  }

  private cleanupMatch(matchId: string, _timestamp: number): void {
    this.groupStaging.delete(matchId);
    for(const participant of this.matches.get(matchId)?.participants??[])this.unavailableArenaPositions.delete(participant.playerId);
    const match = this.matches.get(matchId);
    if (!match) return;

    for (const p of match.participants) {
      if(this.stagedFfaPlayers.get(p.playerId)===matchId)this.stagedFfaPlayers.delete(p.playerId);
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

  public tick(timestamp = Date.now(), processEffects = true): CombatRuntimeTickResult {
    const timedOutMatches: ColosseumMatch[] = [];
    const settledMatches: ColosseumMatch[] = [];
    this.flushConfirmedArenaDeaths();

    // 1. Process pending deferred mutations
    const processedMutationsCount = processEffects ? this.processDeferredMutations() : 0;

    // 2. Check timeouts for active matches
    for (const [matchId, match] of this.matches.entries()) {
      if (match.state === 'ACTIVE' && isMatchTimedOut(match, timestamp)) {
        const timedOut = checkTimeout(match, timestamp);
        this.matches.set(matchId, timedOut);
        timedOutMatches.push(timedOut);
        this.handleGGTransition(timedOut, timestamp);
      }
    }

    // 3. Check GG duration expiration for settling
    for (const [matchId, match] of this.matches.entries()) {
      if (match.state === 'GG') {
        const ggStart = match.ggStartedAt ?? match.combatStartedAt ?? match.createdAt;
        if (timestamp - ggStart >= this.config.ggDurationMs) {
          const settled = this.settleGGMatch(matchId, timestamp);
          settledMatches.push(settled);
        }
      }
    }

    // 4. Clean up expired combat tags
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
      processedMutationsCount,
    };
  }
}

/**
 * Factory to create a CombatRuntime instance.
 */
export function createCombatRuntime(
  config?: Partial<CombatZoneConfig>,
  env?: CombatEnvironmentPort
): CombatRuntime {
  return new CombatRuntime(config, env);
}
