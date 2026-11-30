import {arenaRelocationBlocksRuntime} from '../runtime/arena_relocation_state.js';
import {MeleeEvidence} from '../runtime/melee_evidence.js';
import {PhoenixInterceptions} from '../runtime/phoenix_interceptions.js';
import {installCombatLogNative} from './combat_log_native.js';
import {ArenaCheckpoint,type CheckpointPlayer} from './arena_checkpoint.js';
import {combatEffectsFor} from '../runtime/owned_combat_effects.js';
/**
 * Fail-closed Bedrock combat adapter. Commissioned geometry, healthy bank state,
 * financial qualification and native custody qualification are required before
 * subscriptions activate. Native writes run in a writable server phase.
 *
 * Recovery markers load before subscriptions and remain durable until verified,
 * session-checked consequence receipts commit. They hold no money or item custody.
 * Six-slot durability writeback alone does not qualify whole-item preservation.
 * Financial commands report unavailable until authoritative services exist.
 */

import {
  world,
  system,
  EquipmentSlot,
  type Player,
} from "@minecraft/server";
import type { EconomyPlatform } from "./types.js";
import { financialServices,handleFinancialCommand,setFinancialCombatPort,isBountyCombatAllowed,resolveAttackingPlayer,type ArenaAdmissionPort } from "./financial_gameplay.js";
import { type ColosseumMatch } from "../core/colosseum_engine.js";
import {readPracticeEntry,returnPracticePlayer} from './practice_return.js';
import type { StoragePort } from "../core/ports.js";
import { WorldStoragePort } from "../runtime/storage.js";
import { CombatLifecycle, type CombatRecoveryActions } from "../runtime/combat_lifecycle.js";
import {
  CombatRuntime,
  isValidArmorSnapshot,
  type CombatEnvironmentPort,
  type CombatPreHurtEvent,
  type ArmorDurabilitySnapshot,
  type ArmorPieceSnapshot,
  type Coordinate3D,
  type BoundingBox3D,
  type CombatZoneConfig,
} from "../runtime/combat_runtime.js";
import {
  TrackerCompassManager,
} from "../runtime/tracker_compass.js";
import { BountyEngine } from "../core/bounty_engine.js";
// ============================================================================
// Types & Domain Interfaces
// ============================================================================

export interface CombatZoneCoordinates {
  readonly plazaSafeBounds: BoundingBox3D;
  readonly arenaBounds: BoundingBox3D;
  readonly arenaPublicBounds?:BoundingBox3D;
  readonly arenaFloorSections?: readonly BoundingBox3D[];
  readonly arenaTeamSpawns?: Readonly<Record<'team_a'|'team_b',readonly Coordinate3D[]>>;
  readonly arenaFfaSpawns?:readonly Coordinate3D[];
  readonly safePlazaSpawn: Coordinate3D;
  readonly arenaSpectatorSpawn: Coordinate3D;
  readonly arenaCheckpoint?:Coordinate3D;
  readonly dimension?: string;
  readonly combatTagDurationMs?: number;
  readonly ggDurationMs?: number;
  readonly maxMatchDurationMs?: number;
}

export interface FinancialReadinessPort {
  /**
   * Reports whether authoritative financial gateway and persistence are qualified.
   * Mere presence of methods/functions does NOT qualify financial readiness!
   */
  readonly isQualified: boolean;
  readonly reason?: string;
}

export interface NativeCustodyReadinessPort {
  readonly isQualified: boolean;
  readonly reason?: string;
}

export interface CombatSubsystemDependencies {
  /** Source-bound shutdown/departure/native grave qualification; false by default. */
  readonly combatLogPort?: {readonly isQualified:boolean};
  readonly zoneConfig?: CombatZoneCoordinates;
  readonly financialPort?: FinancialReadinessPort;
  readonly nativeCustodyPort?: NativeCustodyReadinessPort;
  readonly combatEnvPort?: CombatEnvironmentPort;
  readonly playerResolver?: (playerId: string) => Player | undefined;
  readonly recoveryStorage?: StoragePort;
  readonly recoveryActions?: CombatRecoveryActions;
  readonly arenaCheckpointService?:Pick<ArenaCheckpoint,'prepare'|'activate'|'countdown'|'finish'|'announceFight'>&Partial<Pick<ArenaCheckpoint,'withdraw'|'atEntrance'|'preparePractice'|'activatePractice'|'practiceCountdown'>>;
}

/** Shared production wiring. Proofs stay false until exact-source native
 * qualification; live money health is rechecked rather than captured at boot. */
export function productionCombatReadiness(platform:EconomyPlatform):Pick<CombatSubsystemDependencies,'financialPort'|'nativeCustodyPort'|'combatLogPort'> {
  const proof=(kind:'practice'|'policy')=>{try{return (kind==='practice'?platform.isNativePracticeQualified?.():platform.isNativeCompetitivePolicyQualified?.())===true;}catch{return false;}};
  return {
    financialPort:{get isQualified(){try{const diag=platform.engine?.getDiagnostics();return !!diag&&diag.healthy&&diag.invariantHolds&&diag.discrepancyCoins===0;}catch{return false;}}},
    nativeCustodyPort:{get isQualified(){return proof('practice')&&proof('policy');}},
    combatLogPort:{get isQualified(){return proof('policy');}},
  };
}

export interface CombatReadinessReport {
  readonly operational: boolean;
  readonly bankCommissioned: boolean;
  readonly bankHealthy: boolean;
  readonly bankMaintenance: boolean;
  readonly bankFrozen: boolean;
  readonly zoneCommissioned: boolean;
  readonly nativeCustodyQualified: boolean;
  readonly financialQualified: boolean;
  readonly blockers: readonly string[];
}

export interface CombatInstallationResult {
  readonly operational: boolean;
  readonly readiness: CombatReadinessReport;
  readonly subscriptionsInstalled: boolean;
}

export interface BedrockEquippableComponent {
  getEquipment(slot: EquipmentSlot | string): any;
  setEquipment(slot: EquipmentSlot | string, item?: any): boolean;
}

export interface BedrockAttributeComponent {
  currentValue: number;
  effectiveMax?: number;
  setCurrentValue(value: number): boolean;
}

// Canonical SDK EquipmentSlot mapping (0: Head, 1: Chest, 2: Legs, 3: Feet, 4: Offhand, 5: Mainhand)
export const EQUIPMENT_SLOT_MAPPING: readonly { readonly index: number; readonly slot: EquipmentSlot }[] = Object.freeze([
  { index: 0, slot: EquipmentSlot.Head ?? "Head" },
  { index: 1, slot: EquipmentSlot.Chest ?? "Chest" },
  { index: 2, slot: EquipmentSlot.Legs ?? "Legs" },
  { index: 3, slot: EquipmentSlot.Feet ?? "Feet" },
  { index: 4, slot: EquipmentSlot.Offhand ?? "Offhand" },
  { index: 5, slot: EquipmentSlot.Mainhand ?? "Mainhand" },
]);

/**
 * Uncommissioned zone configuration with zero active volume in world.
 * Ensures that without explicit validated commissioning, no arbitrary
 * world coordinates are protected or intercepted.
 */
export const UNCOMMISSIONED_ZONE_CONFIG: CombatZoneConfig = Object.freeze({
  dimension: "uncommissioned:none",
  plazaSafeBounds: Object.freeze({
    min: Object.freeze({ x: 0, y: -999, z: 0 }),
    max: Object.freeze({ x: -1, y: -999, z: -1 }),
  }),
  arenaBounds: Object.freeze({
    min: Object.freeze({ x: 0, y: -999, z: 0 }),
    max: Object.freeze({ x: -1, y: -999, z: -1 }),
  }),
  safePlazaSpawn: Object.freeze({ x: 0, y: -999, z: 0 }),
  arenaSpectatorSpawn: Object.freeze({ x: 0, y: -999, z: 0 }),
  combatTagDurationMs: 10_000,
  ggDurationMs: 6_000,
  maxMatchDurationMs: 300_000,
});

function validateCommissionedZone(config: CombatZoneCoordinates): CombatZoneCoordinates {
  const point = (p: any) => p && [p.x,p.y,p.z].every(Number.isFinite);
  const box = (b: any) => b && point(b.min) && point(b.max) && ['x','y','z'].every(k=>b.min[k]<b.max[k]);
  const inside = (p: any,b: any) => point(p) && ['x','y','z'].every(k=>p[k]>=b.min[k]&&p[k]<=b.max[k]);
  if (!config || typeof config.dimension !== 'string' || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(config.dimension) ||
      !box(config.plazaSafeBounds) || !box(config.arenaBounds) ||
      !inside(config.safePlazaSpawn,config.plazaSafeBounds) || !inside(config.arenaSpectatorSpawn,config.plazaSafeBounds)) throw new Error('Invalid commissioned arena geometry');
  if (['x','y','z'].every(k => {
    const axis=k as keyof Coordinate3D;
    return config.plazaSafeBounds.min[axis]<=config.arenaBounds.max[axis]&&config.arenaBounds.min[axis]<=config.plazaSafeBounds.max[axis];
  })) throw new Error('Arena and plaza overlap');
  if(config.arenaFloorSections!==undefined){
    if(!Array.isArray(config.arenaFloorSections)||config.arenaFloorSections.length<1||config.arenaFloorSections.length>64||config.arenaFloorSections.some(section=>!box(section)||!inside(section.min,config.arenaBounds)||!inside(section.max,config.arenaBounds)))throw new Error('Invalid arena floor footprint');
  }
  if(config.arenaPublicBounds!==undefined&&(!box(config.arenaPublicBounds)||!inside(config.arenaBounds.min,config.arenaPublicBounds)||
    !inside(config.arenaBounds.max,config.arenaPublicBounds)||!inside(config.safePlazaSpawn,config.arenaPublicBounds)))throw Error('Arena public protection must contain the pit and entrance');
  if(config.arenaTeamSpawns!==undefined){
    const starts=config.arenaTeamSpawns;
    if(!Array.isArray(starts.team_a)||!Array.isArray(starts.team_b)||starts.team_a.length!==2||starts.team_b.length!==2)throw new Error('Both arena teams require two verified starting positions');
    const points=[...starts.team_a,...starts.team_b];
    if(new Set(points.map(p=>JSON.stringify(p))).size!==4||points.some(p=>!inside(p,config.arenaBounds)||(config.arenaFloorSections&&!config.arenaFloorSections.some(section=>inside(p,section)))))throw new Error('Fighter starts must be distinct and inside the fighting floor');
  }
  if(config.arenaCheckpoint!==undefined&&(!point(config.arenaCheckpoint)||![config.arenaCheckpoint.x,config.arenaCheckpoint.y,config.arenaCheckpoint.z].every(Number.isSafeInteger)||
    Math.hypot(config.arenaCheckpoint.x+.5-config.safePlazaSpawn.x,config.arenaCheckpoint.y-config.safePlazaSpawn.y,config.arenaCheckpoint.z+.5-config.safePlazaSpawn.z)>6||
    inside({...config.arenaCheckpoint,x:config.arenaCheckpoint.x+.5,y:config.arenaCheckpoint.y+1,z:config.arenaCheckpoint.z+.5},config.arenaBounds)))throw Error('Checkpoint must be a whole block near the entrance, outside the fighting pit');
  return freezeZone(config);
}
export function loadCommissionedZoneConfig(): CombatZoneCoordinates | undefined {
  if(arenaRelocationBlocksRuntime())return undefined;
  if (typeof world.getDynamicProperty !== 'function') return undefined;
  const raw=world.getDynamicProperty('bedrock_econ:combat_zone');
  if (raw===undefined) return undefined;
  if (typeof raw!=='string'){console.warn('[Arena commissioning] Invalid stored geometry type; arena remains disabled');return undefined;}
  try {return validateCommissionedZone(JSON.parse(raw));}
  catch(error){console.warn(`[Arena commissioning] Stored geometry rejected: ${String(error)}`);return undefined;}
}
export function saveCommissionedZoneConfig(config: CombatZoneCoordinates | undefined): void {
  const raw=config ? JSON.stringify(validateCommissionedZone(config)) : undefined;
  world.setDynamicProperty('bedrock_econ:combat_zone',raw);
  if (world.getDynamicProperty('bedrock_econ:combat_zone')!==raw) throw new Error('Arena configuration publication is unverified');
}

// ============================================================================
// Internal State
// ============================================================================

let combatRuntimeInstance: CombatRuntime | undefined;
let trackerManagerInstance: TrackerCompassManager | undefined;
let bountyEngineInstance: BountyEngine | undefined;
let subscriptionsActive = false;
let activePlatform: EconomyPlatform | undefined;
let activeDependencies: CombatSubsystemDependencies | undefined;
let sourceDependencies: CombatSubsystemDependencies | undefined;
let inPreHurtRestrictedPhase = false;
let lifecycle: CombatLifecycle | undefined;
let installationFailure: string | undefined;
let installationGeneration = 0;
let sessionCounter = 0;
const sessions = new Map<string, { player: Player; token: string }>();
const subscriptionCleanup: Array<() => void> = [];

// ============================================================================
// Player Resolution
// ============================================================================

function findBedrockPlayer(playerId: string, customResolver?: (id: string) => Player | undefined): Player | undefined {
  if (customResolver) {
    const custom = customResolver(playerId);
    if (custom) return custom;
  }
  try {
    for (const p of world.getAllPlayers()) {
      if (p.id === playerId || (activePlatform && activePlatform.account(p) === playerId)) return p;
    }
  } catch {
    // Fail closed on error in player lookup
  }
  return undefined;
}

// ============================================================================
// Production Readiness Gate Evaluation
// ============================================================================

export function evaluateCombatReadiness(
  platform?: EconomyPlatform,
  dependencies?: CombatSubsystemDependencies
): CombatReadinessReport {
  try { return evaluateReadiness(platform, dependencies); }
  catch (err) {
    return {operational:false, bankCommissioned:false, bankHealthy:false, bankMaintenance:true,
      bankFrozen:true, zoneCommissioned:false, nativeCustodyQualified:false, financialQualified:false,
      blockers:[`READINESS_CHECK_FAILED: ${String(err)}`]};
  }
}

function evaluateReadiness(platform?: EconomyPlatform, dependencies?: CombatSubsystemDependencies): CombatReadinessReport {
  const blockers: string[] = [];

  // 1. Platform Bank Commissioning
  let bankCommissioned = false;
  if (platform) {
    const comm = platform.engine?.getBankCommission();
    bankCommissioned = comm?.commissioned === true;
  }
  if (!bankCommissioned) {
    blockers.push("BANK_NOT_COMMISSIONED");
  }

  // 2. Platform Bank Health & Invariant Integrity
  let bankHealthy = false;
  let bankFrozen = false;
  if (platform) {
    const diag = platform.engine?.getDiagnostics();
    const discrepancy = diag?.discrepancyCoins;
    const invHolds = diag?.invariantHolds === true;
    const isHealthy = diag?.healthy === true;
    const quarantineCount = diag?.quarantineCount;
    const pendingQuarantine = diag?.pendingQuarantineCount;

    bankHealthy = isHealthy && invHolds && discrepancy === 0 && Number.isSafeInteger(quarantineCount) && Number.isSafeInteger(pendingQuarantine);
    bankFrozen = !invHolds || quarantineCount !== 0 || pendingQuarantine !== 0;
  }
  if (!bankHealthy) {
    blockers.push("BANK_UNHEALTHY_OR_INVARIANT_VIOLATION");
  }
  if (bankFrozen) {
    blockers.push("BANK_FROZEN_OR_QUARANTINED");
  }

  // 3. Platform Bank Maintenance
  let bankMaintenance = true;
  if (platform) {
    bankMaintenance = platform.bank?.isMaintenance() !== false;
  }
  if (bankMaintenance) {
    blockers.push("BANK_IN_MAINTENANCE");
  }

  // 4. Commissioned Zone Configuration
  let zoneCommissioned = false;
  if (dependencies?.zoneConfig) {
    const z = dependencies.zoneConfig;
    const finite = (p: Coordinate3D | undefined): p is Coordinate3D =>
      !!p && [p.x,p.y,p.z].every(Number.isFinite);
    const bounds = (b: BoundingBox3D): boolean => !!b && finite(b.min) && finite(b.max) &&
      b.min.x < b.max.x && b.min.y < b.max.y && b.min.z < b.max.z;
    const inside = (p: Coordinate3D, b: BoundingBox3D): boolean => finite(p) &&
      p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z;
    const timing = (n: number | undefined, limit: number): boolean => n === undefined ||
      (Number.isSafeInteger(n) && n > 0 && n <= limit);
    const validBounds = bounds(z.plazaSafeBounds) && bounds(z.arenaBounds);
    const overlap = validBounds && ['x','y','z'].every(axis => {
      const k = axis as keyof Coordinate3D;
      return z.plazaSafeBounds.min[k] <= z.arenaBounds.max[k] && z.arenaBounds.min[k] <= z.plazaSafeBounds.max[k];
    });
    let detailedGeometryValid=false;
    try{validateCommissionedZone(z);detailedGeometryValid=true;}catch{/* remains uncommissioned */}
    zoneCommissioned = detailedGeometryValid && validBounds && !overlap &&
      typeof z.dimension === 'string' && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(z.dimension) &&
      inside(z.safePlazaSpawn,z.plazaSafeBounds) && inside(z.arenaSpectatorSpawn,z.plazaSafeBounds) &&
      timing(z.combatTagDurationMs,10_000) && timing(z.ggDurationMs,6_000) && timing(z.maxMatchDurationMs,300_000);
  }

  if (!zoneCommissioned) {
    blockers.push("ZONE_NOT_COMMISSIONED: default world coordinates disabled; validated zone bounds required");
  }

  // 5. Native Equipment Custody Qualification
  // Production wiring reads the exact-source native gates, never method presence.
  let nativeCustodyQualified = false;
  if (dependencies?.nativeCustodyPort) {
    nativeCustodyQualified = dependencies.nativeCustodyPort.isQualified === true;
  }
  if (!nativeCustodyQualified) {
    blockers.push("NATIVE_CUSTODY_NOT_QUALIFIED: whole-equipment preservation (broken items, swaps, offhand/mainhand) pending BDS qualification");
  }

  // 6. Authoritative Financial Readiness Qualification
  // Never declared qualified from mere function presence or mock money injection
  let financialQualified = false;
  if (dependencies?.financialPort) {
    financialQualified = dependencies.financialPort.isQualified === true;
  }
  if (!financialQualified) {
    blockers.push("FINANCIAL_GATEWAY_NOT_QUALIFIED: authoritative financial root transactions and ledger qualification pending");
  }

  const before = world.beforeEvents as Record<string, any>;
  const after = world.afterEvents as Record<string, any>;
  if (![before?.entityHurt,after?.entityHurt,after?.entityDie,after?.playerLeave,after?.playerSpawn].every(signal =>
    typeof signal?.subscribe === 'function' && typeof signal?.unsubscribe === 'function') ||
    typeof system.run !== 'function' || typeof system.runInterval !== 'function') blockers.push('COMBAT_EVENT_CAPABILITY_MISSING');
  if (installationFailure || lifecycle?.failure) blockers.push(`COMBAT_RECOVERY_OR_INSTALLATION_FENCED: ${installationFailure ?? lifecycle?.failure}`);
  const operational = blockers.length === 0;

  return {
    operational,
    bankCommissioned,
    bankHealthy,
    bankMaintenance,
    bankFrozen,
    zoneCommissioned,
    nativeCustodyQualified,
    financialQualified,
    blockers,
  };
}

export function isCombatSubsystemOperational(): boolean {
  if(arenaRelocationBlocksRuntime())return false;
  const readiness = evaluateCombatReadiness(activePlatform, activeDependencies);
  return subscriptionsActive && lifecycle?.healthy === true && readiness.operational;
}

// ============================================================================
// Production Bedrock Combat Environment Port Factory
// ============================================================================

/**
 * Creates the authoritative Bedrock port for CombatRuntime.
 *
 * Implements:
 * - Equipment get -> clone item durability -> setEquipment with SDK EquipmentSlot -> readback and identity verification.
 * - Health and saturation setters with SDK effectiveMax clamping and fail-closed error handling.
 * - Prohibition of native writes during pre-hurt restricted phase.
 * - Qualification gate: isArenaCustodyQualified returns false in production.
 */
export function createBedrockCombatEnvironmentPort(
  playerResolver?: (playerId: string) => Player | undefined
): CombatEnvironmentPort & { isArenaCustodyQualified(playerId: string): boolean } {
  const getPlayer = (playerId: string): Player | undefined => {
    return findBedrockPlayer(playerId, playerResolver);
  };

  return {
    isSafeArenaSpawn(location:Coordinate3D,dimension:string):boolean {
      try {const dim=world.getDimension(dimension),p={x:Math.floor(location.x),y:Math.floor(location.y),z:Math.floor(location.z)};
       return dim.getBlock(p)?.isAir===true&&dim.getBlock({...p,y:p.y+1})?.isAir===true&&dim.getBlock({...p,y:p.y-1})?.isSolid===true;
      }catch{return false;}
    },
    getPlayerPosition(playerId:string){const p=getPlayer(playerId);return p?.isValid?{location:{...p.location},dimension:p.dimension.id}:undefined;},
    teleportPlayer(playerId: string, location: Coordinate3D, dimensionName?: string): void {
      if (inPreHurtRestrictedPhase) {
        throw new Error(`[CombatRuntime:Port] teleportPlayer rejected: cannot execute native writes during pre-hurt restricted phase`);
      }
      const p = getPlayer(playerId);
      if (!p || !p.isValid) throw new Error(`Player ${playerId} unavailable for teleport`);
      if (p && p.isValid) {
        try {
          const dim = dimensionName ? world.getDimension(dimensionName) : p.dimension;
          p.teleport(location, { dimension: dim });
        } catch (err) {
          console.warn(`[CombatRuntime:Port] Teleport failed for ${playerId}: ${String(err)}`);
          throw err;
        }
      }
    },

    restoreHealthAndSaturation(playerId: string, health = 20, saturation = 20): void {
      if (inPreHurtRestrictedPhase) {
        throw new Error(`[CombatRuntime:Port] restoreHealthAndSaturation rejected: cannot execute native writes during pre-hurt restricted phase`);
      }
      const p = getPlayer(playerId);
      if (!p || !p.isValid) {
        throw new Error(`[CombatRuntime:Port] restoreHealthAndSaturation failed: Player ${playerId} not found or invalid`);
      }

      // 1. Health restoration with actual effectiveMax clamp & fail-closed check
      const healthComp = p.getComponent("minecraft:health") as BedrockAttributeComponent | undefined;
      if (!healthComp || typeof healthComp.setCurrentValue !== "function") {
        throw new Error(`[CombatRuntime:Port] Health component unavailable for player ${playerId}`);
      }
      const maxHp = typeof healthComp.effectiveMax === "number" ? healthComp.effectiveMax : 20;
      const clampedHp = Math.max(0, Math.min(maxHp, health));
      const healthOk = healthComp.setCurrentValue(clampedHp);
      if (healthOk === false) {
        throw new Error(`[CombatRuntime:Port] Health setCurrentValue returned false for player ${playerId}`);
      }

      // 2. Hunger and Saturation restoration via appropriate Bedrock SDK components
      try {
        const hungerComp = (p.getComponent("minecraft:player.hunger") ?? p.getComponent("minecraft:hunger")) as BedrockAttributeComponent | undefined;
        if (hungerComp && typeof hungerComp.setCurrentValue === "function") {
          const maxHunger = typeof hungerComp.effectiveMax === "number" ? hungerComp.effectiveMax : 20;
          const clampedHunger = Math.max(0, Math.min(maxHunger, saturation));
          hungerComp.setCurrentValue(clampedHunger);
        }

        const satComp = (p.getComponent("minecraft:player.saturation") ?? p.getComponent("minecraft:saturation")) as BedrockAttributeComponent | undefined;
        if (satComp && typeof satComp.setCurrentValue === "function") {
          const maxSat = typeof satComp.effectiveMax === "number" ? satComp.effectiveMax : 20;
          const clampedSat = Math.max(0, Math.min(maxSat, saturation));
          satComp.setCurrentValue(clampedSat);
        }
      } catch (err) {
        console.warn(`[CombatRuntime:Port] Saturation/hunger setter warning for ${playerId}: ${String(err)}`);
      }
    },

    applyEffect(playerId: string, effect: string, durationTicks: number, amplifier: number): void {
      if (inPreHurtRestrictedPhase) {
        throw new Error(`[CombatRuntime:Port] applyEffect rejected: cannot execute native writes during pre-hurt restricted phase`);
      }
      const p = getPlayer(playerId);
      if (p && p.isValid) {
        try {
          combatEffectsFor(p).apply(effect,durationTicks,amplifier);
        } catch (err) {
          console.warn(`[CombatRuntime:Port] ApplyEffect failed for ${playerId}: ${String(err)}`);
          throw err;
        }
      }
    },

    removeEffect(playerId: string, effect: string): void {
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

    setOnFire(playerId: string, durationSeconds: number): void {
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

    applyKnockback(targetId: string, sourceLocation: Coordinate3D, blocks: number): void {
      if (inPreHurtRestrictedPhase) {
        throw new Error(`[CombatRuntime:Port] applyKnockback rejected: cannot execute native writes during pre-hurt restricted phase`);
      }
      const p = getPlayer(targetId);
      if (p && p.isValid) {
        try {
          const dx = p.location.x - sourceLocation.x;
          const dz = p.location.z - sourceLocation.z;
          const mag = Math.sqrt(dx * dx + dz * dz) || 1;
          p.applyKnockback({ x: (dx / mag) * blocks, z: (dz / mag) * blocks }, 0.4);
        } catch (err) {
          console.warn(`[CombatRuntime:Port] ApplyKnockback failed for ${targetId}: ${String(err)}`);
          throw err;
        }
      }
    },

    broadcastMessage(message: string): void {
      try {
        world.sendMessage(message);
      } catch (err) {
        console.warn(`[CombatRuntime:Port] BroadcastMessage failed: ${String(err)}`);
      }
    },

    sendMessage(playerId: string, message: string): void {
      const p = getPlayer(playerId);
      if (p && p.isValid) {
        try {
          p.sendMessage(message);
        } catch (err) {
          console.warn(`[CombatRuntime:Port] SendMessage failed for ${playerId}: ${String(err)}`);
        }
      }
    },

    playSound(playerId: string, sound: string): void {
      const p = getPlayer(playerId);
      if (p && p.isValid) {
        try {
          p.playSound(sound);
        } catch (err) {
          console.warn(`[CombatRuntime:Port] PlaySound failed for ${playerId}: ${String(err)}`);
        }
      }
    },

    getPlayerHealth(playerId: string): { currentValue: number; effectiveMax: number } | undefined {
      const p = getPlayer(playerId);
      if (!p || !p.isValid) {
        return undefined; // Fail closed
      }
      try {
        const comp = p.getComponent("minecraft:health") as BedrockAttributeComponent | undefined;
        if (comp && typeof comp.currentValue === "number") {
          const effectiveMax = typeof comp.effectiveMax === "number" ? comp.effectiveMax : 20;
          return {
            currentValue: Math.max(0, Math.min(effectiveMax, comp.currentValue)),
            effectiveMax,
          };
        }
      } catch {
        // Fail closed on read failure
        return undefined;
      }
      return undefined;
    },

    getArmorDurability(playerId: string): ArmorDurabilitySnapshot | undefined {
      const p = getPlayer(playerId);
      if (!p || !p.isValid) {
        return undefined; // Fail closed
      }
      try {
        const equippable = p.getComponent("minecraft:equippable") as BedrockEquippableComponent | undefined;
        if (!equippable) {
          return undefined; // Fail closed if equippable component missing
        }

        const pieces: ArmorPieceSnapshot[] = [];
        for (const mapping of EQUIPMENT_SLOT_MAPPING) {
          const item = equippable.getEquipment(mapping.slot);
          if (item) {
            const dur = item.getComponent("minecraft:durability") as { damage: number } | undefined;
            pieces.push({
              slot: mapping.index,
              typeId: item.typeId,
              damage: dur?.damage ?? 0,
            });
          }
        }

        return { playerId, timestamp: Date.now(), pieces };
      } catch {
        // Fail closed on read failure
        return undefined;
      }
    },

    setArmorDurability(playerId: string, snapshot: ArmorDurabilitySnapshot): void {
      if (inPreHurtRestrictedPhase) {
        throw new Error(`[CombatRuntime:Port] setArmorDurability rejected: cannot execute native writes during pre-hurt restricted phase`);
      }
      if (!isValidArmorSnapshot(snapshot,playerId)) throw new Error('Invalid equipment restoration preimage');
      const p = getPlayer(playerId);
      if (!p || !p.isValid) {
        throw new Error(`[CombatRuntime:Port] setArmorDurability failed: Player ${playerId} not found or invalid`);
      }

      const equippable = p.getComponent("minecraft:equippable") as BedrockEquippableComponent | undefined;
      if (!equippable) {
        throw new Error(`[CombatRuntime:Port] EntityEquippableComponent unavailable for player ${playerId}`);
      }

      const slotLookup: Record<number, EquipmentSlot> = {};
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

        // Clone/update item durability
        const dur = currentItem.getComponent("minecraft:durability") as { damage: number } | undefined;
        if (dur) {
          dur.damage = piece.damage;
        }

        // Commit via setEquipment
        const setOk = equippable.setEquipment(sdkSlot, currentItem);
        if (setOk === false) {
          throw new Error(`[CombatRuntime:Port] setEquipment returned false for slot ${sdkSlot} on player ${playerId}`);
        }

        // Readback and identity verification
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
          const readbackDur = readback.getComponent("minecraft:durability") as { damage: number } | undefined;
          if (!readbackDur || readbackDur.damage !== piece.damage) {
            throw new Error(
              `[CombatRuntime:Port] Equipment readback durability mismatch in slot ${sdkSlot}: expected damage ${piece.damage}, got ${readbackDur?.damage}`
            );
          }
        }
      }
    },

    isArenaCustodyQualified(_playerId: string): boolean {
      // Native actual-death custody preserves the engine's original equipment;
      // no armor snapshot/writeback is used. The all-format stopped native proof
      // must qualify this path before production admission can become available.
      try{return activePlatform?.isNativePracticeQualified?.()===true;}catch{return false;}
    },
  };
}

// ============================================================================
// Accessors & Subsystem Lifecycle
// ============================================================================

export function getCombatRuntime(): CombatRuntime {
  if (!combatRuntimeInstance) {
    const zoneConfig = activeDependencies?.zoneConfig;
    const bankState = activePlatform?.bank?.getState?.();
    const getCommissionedBank = () => {
      const bank=activePlatform?.engine.getBankCommission();
      return bank?.commissioned?{dimension:bank.dimension,bounds:bank.bounds}:undefined;
    };

    const config: CombatZoneConfig = zoneConfig
      ? Object.freeze({
          dimension: zoneConfig.dimension ?? bankState?.dimension ?? "minecraft:overworld",
          plazaSafeBounds: zoneConfig.plazaSafeBounds,
          arenaBounds: zoneConfig.arenaBounds,
          arenaPublicBounds:zoneConfig.arenaPublicBounds,
          arenaFloorSections: zoneConfig.arenaFloorSections,
          arenaTeamSpawns: zoneConfig.arenaTeamSpawns,
          arenaFfaSpawns:zoneConfig.arenaFfaSpawns,
          safePlazaSpawn: zoneConfig.safePlazaSpawn,
          arenaSpectatorSpawn: zoneConfig.arenaSpectatorSpawn,
          combatTagDurationMs: zoneConfig.combatTagDurationMs ?? 10_000,
          ggDurationMs: zoneConfig.ggDurationMs ?? 6_000,
          maxMatchDurationMs: zoneConfig.maxMatchDurationMs ?? 300_000,
          getCommissionedBank,
          allowEquipmentWear: true,
          arenaNativeDeaths: true,
          withdrawPractice:(accountId:string)=>{
            const finance=financialServices();if(!finance?.arena?.withdrawPractice)return;
            finance.arena.withdrawPractice(accountId);return combatRuntimeInstance?.getPlayerActiveMatch(accountId);
          },
          isBountyCombatAllowed: (targetId: string, attackerId?: string) => isBountyCombatAllowed(targetId, attackerId),
          resolveAccountId: (entityId: string) => {
            const player = findBedrockPlayer(entityId, activeDependencies?.playerResolver);
            if (player && activePlatform) {
              try { return activePlatform.account(player); } catch {}
            }
            return entityId;
          },
          resolveEntityId: (accountId: string) => {
            const player = findBedrockPlayer(accountId, activeDependencies?.playerResolver);
            return player ? player.id : accountId;
          },
        })
      : Object.freeze({
          ...UNCOMMISSIONED_ZONE_CONFIG,
          dimension: bankState?.dimension ?? UNCOMMISSIONED_ZONE_CONFIG.dimension,
          getCommissionedBank,
          allowEquipmentWear: true,
          arenaNativeDeaths: true,
          isBountyCombatAllowed: (targetId: string, attackerId?: string) => isBountyCombatAllowed(targetId, attackerId),
          resolveAccountId: (entityId: string) => {
            const player = findBedrockPlayer(entityId, activeDependencies?.playerResolver);
            if (player && activePlatform) {
              try { return activePlatform.account(player); } catch {}
            }
            return entityId;
          },
          resolveEntityId: (accountId: string) => {
            const player = findBedrockPlayer(accountId, activeDependencies?.playerResolver);
            return player ? player.id : accountId;
          },
        });

    const envPort = activeDependencies?.combatEnvPort ?? createBedrockCombatEnvironmentPort(activeDependencies?.playerResolver);
    const bound = Object.create(null) as CombatEnvironmentPort;
    for (const method of ['teleportPlayer','restoreHealthAndSaturation','applyEffect','removeEffect','setOnFire',
      'applyKnockback','broadcastMessage','sendMessage','playSound','getPlayerHealth','setPlayerHealth',
      'getArmorDurability','setArmorDurability','isArenaCustodyQualified','getPlayerPosition','isSafeArenaSpawn'] as const) {
      const fn = envPort[method];
      if (typeof fn === 'function') Object.defineProperty(bound,method,{
        value:(...args:unknown[])=>Reflect.apply(fn,envPort,args),enumerable:true});
    }
    bound.getSessionIdentity = id => sessions.get(id)?.token;
    combatRuntimeInstance = new CombatRuntime(config, bound);
  }
  return combatRuntimeInstance;
}

export function getTrackerCompassManager(): TrackerCompassManager {
  if (!trackerManagerInstance) {
    trackerManagerInstance = new TrackerCompassManager();
  }
  return trackerManagerInstance;
}

export function getBountyEngine(): BountyEngine {
  if (!bountyEngineInstance) {
    bountyEngineInstance = new BountyEngine();
  }
  return bountyEngineInstance;
}

function createArenaCheckpoint(zone:CombatZoneCoordinates|undefined,resolver?: (id:string)=>Player|undefined):ArenaCheckpoint|undefined {
  if(!zone?.arenaCheckpoint||!zone.dimension)return undefined;
  try{
    const dimension=world.getDimension(zone.dimension),entrance=zone.arenaCheckpoint;
    const interact=world.beforeEvents.playerInteractWithBlock,events=system.afterEvents.scriptEventReceive;
    let sequence=0;const boot=`${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
    const checkpoint=new ArenaCheckpoint({
      // A stopped town can restart with no players loading the arena. Verify
      // its floor when a player approaches or confirms admission.
      entranceSupported(){
        try{const block=dimension.getBlock(entrance);return !!block&&(block.isSolid||block.typeId==='minecraft:bed');}
        catch{return false;}
      },
      subscribeTap(callback){
        const cleanup:Array<()=>void>=[];
        const add=(signal:any,handler:(event:any)=>void)=>{cleanup.push(()=>signal.unsubscribe(handler));signal.subscribe(handler);};
        try{
          add(interact,(event:any)=>callback(event));
          add(world.beforeEvents.playerBreakBlock,(event:any)=>callback(event));
          add(world.afterEvents.entityHitBlock,(event:any)=>{
            if(event.damagingEntity?.typeId==='minecraft:player')callback({player:event.damagingEntity,block:event.hitBlock,cancel:false});
          });
        }catch(error){for(const dispose of cleanup)try{dispose();}catch{}throw error;}
        return ()=>{for(const dispose of cleanup)dispose();};
      },
      subscribeAck(callback){
        const handler=(event:any)=>{
          if(event.id!=='economy:arena_respawn_ack')return;
          try{callback(JSON.parse(event.message),event.sourceType==='Server'&&!event.sourceEntity&&!event.sourceBlock);}catch{ }
        };
        events.subscribe(handler);return ()=>events.unsubscribe(handler);
      },
      send(packet){world.getDimension(zone.dimension!).runCommand('scriptevent economy:arena_respawn '+JSON.stringify(packet));},
      schedule:(callback,ticks)=>system.runTimeout(callback,ticks),clear:handle=>system.clearRun(handle),defer:callback=>{system.run(callback);},
      nonce:()=>`${boot}_${++sequence}`,
      finishAcknowledged(matchId,playerId){
        const finance=financialServices();if(!finance)throw Error('Arena cleanup service unavailable');
        for(const record of finance.combat.pendingArenaSpawnCleanup().filter(record=>record.matchId===matchId)){
          const bound=world.getDynamicProperty(`bedrock_econ:account_binding:${record.accountId}`);
          const player=findBedrockPlayer(record.accountId,resolver);
          if(bound===playerId||player?.id===playerId)finance.combat.acknowledgeArenaSpawnCleanup(matchId,record.accountId,Date.now());
        }
      },
      showCountdown(player:CheckpointPlayer,seconds:number){
        const native=findBedrockPlayer(player.id,resolver);
        if(!native||!native.isValid)throw Error('Arena fighter disconnected');
        native.onScreenDisplay.setTitle(seconds?`Fight in ${seconds}`:'Fight!',{
          subtitle:seconds?'Stay in the fighting pit. Combat is protected until the countdown ends.':'Only your registered opponents can fight you.',
          fadeInDuration:0,stayDuration:25,fadeOutDuration:0,
        });
      },
    },zone.dimension,zone.arenaCheckpoint,zone.safePlazaSpawn);
    subscriptionCleanup.push(()=>checkpoint.dispose());return checkpoint;
  }catch(error){console.warn(`[Colosseum] Entrance checkpoint unavailable: ${String(error)}`);return undefined;}
}

export function resetCombatSubsystemForTesting(): void {
  installationGeneration++;
  for (const dispose of subscriptionCleanup.splice(0)) { try { dispose(); } catch {} }
  sessions.clear();
  lifecycle = undefined;
  installationFailure = undefined;
  combatRuntimeInstance = undefined;
  trackerManagerInstance = undefined;
  bountyEngineInstance = undefined;
  subscriptionsActive = false;
  activePlatform = undefined;
  activeDependencies = undefined;
  sourceDependencies = undefined;
  inPreHurtRestrictedPhase = false;
  try { setFinancialCombatPort(undefined, () => 'WILDERNESS'); } catch {}
}

/**
 * Installs the combat, bounty, and royal expansion subsystem into Bedrock.
 *
 * Safe scoped production gate:
 * - Takes optional validated commissioned zone/readiness dependencies.
 * - DEFAULT feature disabled before subscriptions and mutations unless:
 *   platform bank is commissioned, healthy invariant holds, zero discrepancy,
 *   not frozen/quarantined, not in maintenance, and explicit native custody and
 *   financial readiness are qualified.
 * - No default coordinates active in the world.
 */
export function installCombatAndBountySubsystem(
  platform?: EconomyPlatform,
  dependencies?: CombatSubsystemDependencies
): CombatInstallationResult {
  if (subscriptionsActive) {
    if ((platform && platform !== activePlatform) || (dependencies && dependencies !== sourceDependencies)) {
      // Changing active geometry/ports requires an explicit shutdown/recommissioning flow.
      installationFailure = 'Active combat installation cannot be reconfigured';
    }
    const readiness = evaluateCombatReadiness(activePlatform, activeDependencies);
    return {operational:isCombatSubsystemOperational(),readiness,subscriptionsInstalled:true};
  }
  activePlatform = platform;
  sourceDependencies = dependencies;
  const zoneConfig = dependencies?.zoneConfig ?? loadCommissionedZoneConfig();
  // Own an immutable geometry copy; mutable health/maintenance services are rechecked.
  activeDependencies = (dependencies || zoneConfig) ? {
    ...dependencies,
    zoneConfig: zoneConfig ? freezeZone(zoneConfig) : undefined
  } : undefined;
  combatRuntimeInstance = undefined;
  const runtime = getCombatRuntime();
  const checkpoint=activeDependencies?.arenaCheckpointService??createArenaCheckpoint(activeDependencies?.zoneConfig,activeDependencies?.playerResolver);
  const ffaAdmissions=new Map<string,Promise<void>>();
  const arenaPort: ArenaAdmissionPort = {
    canFight:(attacker,target)=>runtime.canArenaPlayersFight(attacker,target),
    allowPotionDamage:target=>runtime.isLiveArenaFighter(target),
    withdrawPractice:accountId=>{
      const finance=financialServices();if(!finance)throw Error('Arena finance recovery is unavailable');
      const live=runtime.getPlayerActiveMatch(accountId);
      if(live&&live.kind!==undefined&&live.kind!=='RANKED'&&['QUEUED','STAGING','ACTIVE'].includes(live.state))finance.combat.savePracticeState(live,Date.now());
      const updated=finance.combat.withdrawPractice(accountId,finance.gateway.nextSequence(`arena_withdraw:${accountId}`),Date.now());
      runtime.registerMatch(updated);
      const exiting=updated.state==='GG'?updated.participants.map(p=>p.playerId):[accountId];
      for(const id of exiting){const player=findBedrockPlayer(id,activeDependencies?.playerResolver);if(player)checkpoint?.withdraw?.(updated.matchId,player.id);}
      // The financial state is already inactive and damage-protected. Native
      // entryway transport is deferred and independently verified by its port.
      system.run(()=>{const pending=finance.combat.pendingPracticeReturns().find(p=>p.accountId===accountId);if(pending)try{arenaPort.returnPractice?.(pending);}catch(error){console.warn(`[Practice return] ${String(error)}`);}});
    },
    returnPractice:record=>{
      const finance=financialServices(),zone=activeDependencies?.zoneConfig,player=findBedrockPlayer(record.accountId,activeDependencies?.playerResolver);
      if(!finance||!zone?.dimension||!player?.isValid)return;
      returnPracticePlayer(player,record,finance.combat,{...zone.safePlazaSpawn,dimension:zone.dimension},()=>{
        const current=findBedrockPlayer(record.accountId,activeDependencies?.playerResolver);
        return current===player&&player.isValid&&finance.platform.account(player)===record.accountId;
      },Date.now());
    },
    get qualified(): boolean {
      if (!isCombatSubsystemOperational()) return false;
      const report = evaluateCombatReadiness(activePlatform, activeDependencies);
      if (!report.operational || !report.zoneCommissioned || !report.nativeCustodyQualified || !report.financialQualified) {
        return false;
      }
      return true;
    },
    get practiceQualified():boolean {
      try{return this.qualified&&activePlatform?.isNativePracticeQualified?.()===true&&!!checkpoint?.preparePractice&&!!checkpoint.activatePractice&&!!checkpoint.practiceCountdown&&activeDependencies?.zoneConfig?.arenaFfaSpawns?.length===8;}catch{return false;}
    },
    practiceEligible(accountId,atEntrance):boolean {
      if(!this.practiceQualified||!this.eligible(accountId))return false;
      const player=findBedrockPlayer(accountId,activeDependencies?.playerResolver),finance=financialServices();
      if(!player||!finance||(finance.combatTagUntil?.(accountId)??0)>Date.now()||runtime.isCombatTagged(player.id,Date.now()))return false;
      if(atEntrance&&checkpoint?.atEntrance?.(player)!==true)return false;
      try{readPracticeEntry(player);return !finance.combatLog?.recovery.blocksGameplay(accountId);}catch{return false;}
    },
    eligible(accountId: string): boolean {
      if (!this.qualified||!checkpoint) return false;
      const player = findBedrockPlayer(accountId, activeDependencies?.playerResolver);
      if (!player || !player.isValid) return false;
      const platform = activePlatform;
      if (!platform || platform.bank?.isMaintenance() !== false) return false;
      const rt = getCombatRuntime();
      const entityId = player.id;
      rt.bindPlayerIdentity(entityId, accountId);
      const preflight = rt.validateArenaEquipment(entityId);
      if (!preflight.qualified) return false;
      return true;
    },
    async admit(match: ColosseumMatch):Promise<void> {
      if(match.kind==='FFA'){
        if(!this.practiceQualified)throw Error('Native casual and FFA qualification is unavailable');
        const saved=financialServices()?.combat.matches().find(current=>current.matchId===match.matchId);if(saved)runtime.registerMatch(saved);
        const existing=ffaAdmissions.get(match.matchId);if(existing)return existing;
        const preparing=admitFfa(match.matchId);ffaAdmissions.set(match.matchId,preparing);
        try{await preparing;}finally{if(ffaAdmissions.get(match.matchId)===preparing)ffaAdmissions.delete(match.matchId);}return;
      }
      if(match.kind==='CASUAL'&&!this.practiceQualified)throw Error('Native casual qualification is unavailable');
      const rt = getCombatRuntime();
      rt.registerMatch(match);
      const now = Date.now();
      try {
        if(!checkpoint)throw Error('Ask an operator to register the arena entrance checkpoint');
        const players:Player[]=[];
        for (const p of match.participants) {
          const player=findBedrockPlayer(p.playerId,activeDependencies?.playerResolver);
          if(!player||!player.isValid)throw Error('Arena participant is unavailable');
          rt.bindPlayerIdentity(player.id,p.playerId);
          players.push(player);
        }
        const valid=()=>isCombatSubsystemOperational()&&['QUEUED','STAGING','ACTIVE'].includes(rt.getMatch(match.matchId)?.state??'')&&players.every((player,index)=>{
          const participant=rt.getMatch(match.matchId)?.participants[index];if(participant?.isWithdrawn||participant?.isEliminated||participant?.isDisconnected)return true;
          return player.isValid&&findBedrockPlayer(player.id,activeDependencies?.playerResolver)===player&&financialServices()?.combat.isCurrentArenaReservation(match.participants[index].playerId,match.matchId)===true;
        });
        await checkpoint.prepare(match.matchId,players,valid);
        if(!valid())throw Error('Arena readiness changed before staging');
        if(match.kind==='CASUAL')for(let index=0;index<players.length;index++){
          const participant=rt.getMatch(match.matchId)?.participants[index];if(participant?.isEliminated||participant?.isWithdrawn||participant?.isDisconnected)continue;
          if(!arenaPort.practiceEligible?.(participant!.playerId,true))throw Error('Casual entry combat obligations or health changed');
          financialServices()!.combat.refreshPracticeEntry(participant!.playerId,readPracticeEntry(players[index]),Date.now());
        }
        if(match.kind==='CASUAL')financialServices()!.combat.preparePracticeTransport(match.matchId,rt.getMatch(match.matchId)!.participants.filter(p=>!p.isEliminated&&!p.isWithdrawn&&!p.isDisconnected).map(p=>p.playerId),Date.now());
        rt.startStagingMatch(match.matchId,Date.now());
        if(match.kind==='CASUAL')financialServices()!.combat.savePracticeState(rt.getMatch(match.matchId)!,Date.now());
        financialServices()!.combat.activateArenaAdmission(match.matchId,Date.now());
        await checkpoint.activate(match.matchId,players,valid);
        await checkpoint.countdown(players,()=>valid()&&rt.getMatch(match.matchId)?.state==='STAGING');
        if(!valid())throw Error('Arena readiness changed before combat');
        rt.enforceArenaBoundaries();
        rt.startCombatMatch(match.matchId,Date.now());
        if(match.kind==='CASUAL')financialServices()!.combat.savePracticeState(rt.getMatch(match.matchId)!,Date.now());
        try{checkpoint.announceFight(players);}catch(error){console.warn(`[Colosseum] Fight announcement unavailable: ${String(error)}`);}
      } catch (err) {
        const phase=rt.getMatch(match.matchId)?.state;
        if (phase==='QUEUED'||phase==='STAGING'||phase==='CANCELLED') {
          const failedAt=Date.now();
          const cancelled=phase==='CANCELLED'?rt.getMatch(match.matchId)!:rt.cancelStagingMatch(match.matchId, `Staging failed: ${String(err)}`,failedAt);
          const finance=financialServices();
          if (!finance) throw new Error('Staging failed; financial cancellation remains held for recovery');
          finance.combat.settleArena(cancelled,failedAt);
          checkpoint?.finish(match.matchId,match.participants.map(p=>findBedrockPlayer(p.playerId,activeDependencies?.playerResolver)?.id??
            String(world.getDynamicProperty(`bedrock_econ:account_binding:${p.playerId}`)??p.playerId)));
        }
        throw err;
      }
    },
  };
  async function admitFfa(matchId:string):Promise<void> {
    const finance=financialServices();if(!finance||!checkpoint?.preparePractice||!checkpoint.activatePractice||!checkpoint.practiceCountdown)throw Error('FFA native admission is unavailable');
    // Read this admission's validated record directly; scanning every held
    // match on every checkpoint acknowledgement multiplies ledger work.
    const current=()=>{
      const match=finance.gateway.read<ColosseumMatch>(`arena:match:${matchId}`);
      return match&&!['SETTLED','CANCELLED'].includes(match.state)?match:undefined;
    };
    const initial=current();if(initial?.kind!=='FFA'||initial.state!=='QUEUED'||!Number.isSafeInteger(initial.admissionClosesAt))throw Error('FFA admission round changed');
    const deadline=initial.admissionClosesAt!,ready=new Set<string>(),preparing=new Map<string,Promise<void>>();
    runtime.registerMatch(initial);
    const cancel=(reason:string)=>{
      const match=current();if(!match||!['QUEUED','STAGING'].includes(match.state))return;
      runtime.registerMatch(match);const cancelled=runtime.cancelStagingMatch(matchId,reason,Date.now());
      finance.combat.settleArena(cancelled,Date.now());
      checkpoint.finish(matchId,match.participants.map(p=>findBedrockPlayer(p.playerId,activeDependencies?.playerResolver)?.id??
        String(world.getDynamicProperty(`bedrock_econ:account_binding:${p.playerId}`)??p.playerId)));
    };
    const prepare=async(accountId:string)=>{
      const player=findBedrockPlayer(accountId,activeDependencies?.playerResolver);
      const valid=()=>{
        const match=current(),participant=match?.participants.find(p=>p.playerId===accountId);
        return arenaPort.practiceQualified===true&&Date.now()<deadline&&!!player?.isValid&&findBedrockPlayer(accountId,activeDependencies?.playerResolver)===player&&
          !!match&&['QUEUED','STAGING'].includes(match.state)&&!!participant&&!participant.isEliminated&&!participant.isWithdrawn&&!participant.isDisconnected&&finance.combat.isCurrentArenaReservation(accountId,matchId);
      };
      try{
        if(!player||!valid()||!arenaPort.practiceEligible?.(accountId,true))throw Error('Confirm Join Practice at the entrance without an outside combat obligation');
        runtime.bindPlayerIdentity(player.id,accountId);
        await checkpoint.preparePractice!(matchId,player,valid,Math.max(1,Math.ceil((deadline-Date.now())/50)));
        if(!valid()||!arenaPort.practiceEligible?.(accountId,true))throw Error('Practice admission or entrance changed');
        finance.combat.refreshPracticeEntry(accountId,readPracticeEntry(player),Date.now());
        finance.combat.preparePracticeTransport(matchId,[accountId],Date.now());
        runtime.registerMatch(current()!);
        if(runtime.getMatch(matchId)!.state==='QUEUED'){
          runtime.startStagingMatch(matchId,Date.now(),[accountId]);
          finance.combat.savePracticeState(runtime.getMatch(matchId)!,Date.now());
        }else runtime.stageFfaEntrant(matchId,accountId);
        finance.combat.activateArenaAdmission(matchId,Date.now(),[accountId]);
        await checkpoint.activatePractice!(matchId,player,valid);
        if(!valid())throw Error('Practice countdown ended before native activation');ready.add(accountId);
      }catch(error){
        const participant=current()?.participants.find(p=>p.playerId===accountId);
        if(participant&&!participant.isEliminated&&!participant.isWithdrawn&&!participant.isDisconnected)arenaPort.withdrawPractice!(accountId);
        if(player?.isValid)player.sendMessage(`§e[Practice] Admission cancelled: ${error instanceof Error?error.message:String(error)}`);
      }
    };
    try{
      let shown=31;
      while(Date.now()<deadline){
        const match=current();if(!match||!['QUEUED','STAGING'].includes(match.state)||!arenaPort.practiceQualified)throw Error('FFA readiness changed during countdown');
        for(const participant of match.participants)if(!participant.isEliminated&&!participant.isWithdrawn&&!participant.isDisconnected&&!preparing.has(participant.playerId)){
          const job=prepare(participant.playerId);preparing.set(participant.playerId,job);
          // Native checkpoint acknowledgements and durable entry writes are
          // expensive. Start at most one entrant per tick, retaining the same
          // original deadline and every current-session/readiness check.
          break;
        }
        const seconds=Math.min(30,Math.max(1,Math.ceil((deadline-Date.now())/1000)));
        if(seconds!==shown){shown=seconds;checkpoint.practiceCountdown(match.participants.filter(p=>ready.has(p.playerId)&&!p.isEliminated&&!p.isWithdrawn&&!p.isDisconnected)
          .map(p=>findBedrockPlayer(p.playerId,activeDependencies?.playerResolver)).filter((p):p is Player=>!!p),seconds);}
        await new Promise<void>(resolve=>system.runTimeout(resolve,1));
      }
      // Remove unfinished entrants before allowing any ACTIVE state. Resolving
      // their pending checkpoint promise cannot grant late readiness.
      for(const participant of current()?.participants??[])if(!ready.has(participant.playerId)&&!participant.isEliminated&&!participant.isWithdrawn&&!participant.isDisconnected)arenaPort.withdrawPractice!(participant.playerId);
      const jobs=await Promise.allSettled(preparing.values());for(const job of jobs)if(job.status==='rejected')throw job.reason;
      const match=current();if(!match||match.participants.filter(p=>ready.has(p.playerId)&&!p.isEliminated&&!p.isWithdrawn&&!p.isDisconnected).length<2){cancel('Fewer than two fully admitted practice fighters');return;}
      runtime.registerMatch(match);runtime.enforceArenaBoundaries();
      const checked=runtime.getMatch(matchId)!;
      if(checked.participants.filter(p=>!p.isEliminated&&!p.isWithdrawn&&!p.isDisconnected).length<2){cancel('Fewer than two practice fighters remain');return;}
      runtime.startCombatMatch(matchId,Date.now());finance.combat.savePracticeState(runtime.getMatch(matchId)!,Date.now());
      checkpoint.announceFight(checked.participants.filter(p=>!p.isEliminated&&!p.isWithdrawn&&!p.isDisconnected).map(p=>findBedrockPlayer(p.playerId,activeDependencies?.playerResolver)).filter((p):p is Player=>!!p));
    }catch(error){cancel(`Practice preparation failed: ${String(error)}`);throw error;}
  }
  setFinancialCombatPort(
    arenaPort,
    player => runtime.classifyZone(player.location, player.dimension?.id ?? 'minecraft:overworld')
  );
  lifecycle = new CombatLifecycle(runtime, activeDependencies?.recoveryStorage ?? new WorldStoragePort());
  let readiness = evaluateCombatReadiness(activePlatform, activeDependencies);
  if (!readiness.operational) return {operational:false,readiness,subscriptionsInstalled:false};

  const generation = ++installationGeneration;
  const current = () => generation === installationGeneration;
  const envPlayer = (id: string) => findBedrockPlayer(id, activeDependencies?.playerResolver);
  const registerSession = (player: Player) => {
    const session = {player,token:`session_${Date.now()}_${++sessionCounter}`};
    sessions.set(player.id,session);
    if (activePlatform) {
      try {
        const accountId = activePlatform.account(player);
        if (accountId) runtime.bindPlayerIdentity(player.id, accountId);
      } catch {}
    }
    return session;
  };
  const fail = (err: unknown) => { installationFailure = String(err); console.warn(`[ECONOMY_COMBAT] Fenced: ${installationFailure}`); };
  const meleeEvidence=new MeleeEvidence();
  const pendingPhoenix=new PhoenixInterceptions(()=>financialServices()?.phoenix);
  const scheduleFlush = () => {
    system.run(() => {
      if (!current() || !isCombatSubsystemOperational()) return;
      // Each targeted mutation checks its own captured session in the runtime.
      // An unrelated departure must not fence every remaining arena fighter.
      try {
        pendingPhoenix.flush(Date.now());
        lifecycle!.persist(); runtime.processDeferredMutations();
      }
      catch (err) { fail(err); }
    });
  };
  const subscribe = (signal: any, callback: (event: any) => void) => {
    const guarded = (event: any) => { if (current()) callback(event); };
    // Register rollback before subscribe: a native subscribe may add then throw.
    subscriptionCleanup.push(() => signal.unsubscribe(guarded));
    signal.subscribe(guarded);
  };
  try {
    for (const player of world.getAllPlayers()) registerSession(player);
    const before = world.beforeEvents as Record<string, any>;
    const after = world.afterEvents as Record<string, any>;
    subscribe(before.entityHurt, event => {
      if (event.hurtEntity?.typeId !== 'minecraft:player') return;
      const id = event.hurtEntity.id;
      if (!isCombatSubsystemOperational()) {
        if (runtime.getPlayerActiveMatch(id)) event.cancel = true;
        return;
      }
      try {
        if (!Number.isSafeInteger(system.currentTick) || system.currentTick < 0) throw new Error('Invalid native resolution tick');
        const health=runtime.getEnvironmentPort()?.getPlayerHealth(id);
        if(!health)throw new Error('Native post-damage health observation unavailable');
        if(pendingPhoenix.pending(id)){event.cancel=true;return;}
        const finance=financialServices(),account=activePlatform?.account(event.hurtEntity);
        if(finance&&account)runtime.setStreakState(id,finance.combat.profile(account).streak);
        const preHurt: CombatPreHurtEvent = {
          hurtEntityId:id,damage:event.damage,healthPhase:'POST_DAMAGE',observedHealthAfterDamage:health.currentValue,
          absorptionUnresolved:!!event.hurtEntity.getEffect?.('absorption'),
          phoenixAuthorized:!!finance&&!!account&&finance.phoenix.authorized(account),
          heldTotem:[EquipmentSlot.Mainhand,EquipmentSlot.Offhand].some(slot=>event.hurtEntity.getComponent('minecraft:equippable')?.getEquipment(slot)?.typeId==='minecraft:totem_of_undying'),
          damageSource:{cause:event.damageSource?.cause,damagingEntityId:resolveAttackingPlayer(event.damageSource)?.id??event.damageSource?.damagingEntity?.id,
            isProjectile:!!event.damageSource?.damagingProjectile||event.damageSource?.isProjectile},
          hurtLocation:event.hurtEntity.location,hurtDimension:event.hurtEntity.dimension?.id,
          cancel:false,resolutionTick:system.currentTick,
        };
        inPreHurtRestrictedPhase = true;
        let result;
        try { result = runtime.handleEntityHurtBefore(preHurt); }
        finally { inPreHurtRestrictedPhase = false; }
        if (result.cancelled) event.cancel = true;
        const source=event.damageSource,attacker=source?.damagingEntity;
        if(!event.cancel&&result.action.startsWith('WILDERNESS_')&&source?.cause==='entityAttack'&&!source.damagingProjectile&&attacker?.typeId==='minecraft:player'){
          meleeEvidence.capture(attacker.id,id,event.damage,system.currentTick,{onGround:attacker.isOnGround,falling:attacker.isFalling,climbing:attacker.isClimbing,inWater:attacker.isInWater,flying:attacker.isFlying,gliding:attacker.isGliding,sprinting:attacker.isSprinting,blindness:!!attacker.getEffect('blindness'),riding:!!attacker.getComponent('minecraft:riding')?.entityRidingOn,velocityY:attacker.getVelocity().y});
        }
        if(result.action==='WILDERNESS_PHOENIX_INTERCEPTED'){
          if(!account)throw Error('Phoenix owner unavailable');
          pendingPhoenix.reserve(id,account);
        }
        scheduleFlush();
      } catch (err) {
        if (runtime.getPlayerActiveMatch(id)) event.cancel = true;
        fail(err);
      }
    });
    subscribe(after.entityHurt,event=>{
      const source=event.damageSource,attacker=source?.damagingEntity,target=event.hurtEntity;
      if(source?.cause!=='entityAttack'||source.damagingProjectile||event.damage<=0||attacker?.typeId!=='minecraft:player'||target?.typeId!=='minecraft:player'||!isCombatSubsystemOperational())return;
      if(!attacker.isValid||!target.isValid||attacker.dimension.id!==target.dimension.id||!isBountyCombatAllowed(target.id,attacker.id))return;
      try{
        const finance=financialServices(),account=activePlatform?.account(attacker);if(!finance||!account)return;
        runtime.setStreakState(attacker.id,finance.combat.profile(account).streak);
        runtime.handlePlayerMeleeAttack({attackerId:attacker.id,targetId:target.id,attackerLocation:attacker.location,targetLocation:target.location,dimension:attacker.dimension.id,
          isJumpCrit:meleeEvidence.consume(attacker.id,target.id,event.damage,system.currentTick)},Date.now());
      }catch(error){fail(error);}
    });
    subscribe(after.playerLeave,event => {
      if (!event.playerId || !lifecycle?.healthy) return;
      const session = sessions.get(event.playerId);
      sessions.delete(event.playerId);
      try { lifecycle.disconnect(event.playerId,Date.now(),session?.token ?? `left_${event.playerId}_${Date.now()}`,financialServices()?.combatLog?.ownsWilderness===true); }
      catch (err) { fail(err); }
    });
    if(typeof after.playerDimensionChange?.subscribe==='function')subscribe(after.playerDimensionChange,event=>{
      const player=event.player;if(!player?.id)return;const match=runtime.getPlayerActiveMatch(player.id);
      if((match?.kind==='CASUAL'||match?.kind==='FFA')&&['QUEUED','STAGING','ACTIVE'].includes(match.state)){
        try{const account=runtime.resolveAccountId(player.id);arenaPort.withdrawPractice?.(account);}catch(error){fail(error);}
      }
    });
    subscribe(after.entityDie,event=>{
      if(event.deadEntity?.typeId!=='minecraft:player'||!isCombatSubsystemOperational())return;
      try{
        if(runtime.handleConfirmedArenaDeath(event.deadEntity.id,system.currentTick,Date.now())){
          // Collect all confirmed deaths from this native tick before selecting a
          // winner, including a mutual final hit or a shared potion explosion.
          system.run(()=>{
            if(current()&&isCombatSubsystemOperational())try{
              runtime.flushConfirmedArenaDeaths();
              const finance=financialServices();
              if(finance)for(const outcome of runtime.pendingArenaResults())finance.combat.saveArenaOutcome(outcome,Date.now());
            }catch(error){fail(error);}
          });
        }
      }catch(error){fail(error);}
    });
    subscribe(after.playerSpawn,event => {
      if (!event.initialSpawn || !event.player?.id) return;
      const session = registerSession(event.player);
      system.run(() => {
        if (!current() || !isCombatSubsystemOperational()) return;
        const guard = () => current() && isCombatSubsystemOperational() && sessions.get(event.player.id) === session &&
          envPlayer(event.player.id) === session.player && session.player.isValid;
        try { lifecycle!.reconnect(event.player.id,guard,activeDependencies?.recoveryActions); }
        catch (err) { fail(err); }
      });
    });
    const boundaryGuard=system.runInterval(()=>{
      // This guard examines only the at-most-eight fighters. Monetary readiness is
      // checked by admission, damage and the existing service heartbeat; avoid
      // repeating whole-bank diagnostics every native tick for a position check.
      if(!current()||!subscriptionsActive)return;
      try{runtime.enforceArenaBoundaries();}catch(error){fail(error);}
    },1);
    subscriptionCleanup.push(()=>system.clearRun(boundaryGuard));
    const interval = system.runInterval(() => {
      if (!current() || !isCombatSubsystemOperational()) return;
      try {
        const tickRes = runtime.tick(Date.now(), false);
        const finance=financialServices();
        if(finance)for(const outcome of runtime.pendingArenaResults())finance.combat.saveArenaOutcome(outcome,tickRes.timestamp);
        const results=new Map(tickRes.settledMatches.map(match=>[match.matchId,match]));
        for(const pending of runtime.pendingArenaResults())if(runtime.getMatch(pending.matchId)?.state==='SETTLED')results.set(pending.matchId,runtime.getMatch(pending.matchId)!);
        for (const settled of results.values()) {
          try {
            if(!finance)throw Error('Arena financial settlement service unavailable');
            finance.combat.settleArena(settled, tickRes.timestamp);
            runtime.acknowledgeArenaResult(settled.matchId);
            checkpoint?.finish(settled.matchId,settled.participants.map(p=>findBedrockPlayer(p.playerId,activeDependencies?.playerResolver)?.id??
              String(world.getDynamicProperty(`bedrock_econ:account_binding:${p.playerId}`)??p.playerId)));
          } catch (err) {
            console.warn(`[ECONOMY_COMBAT] Settle arena bridge failed: ${String(err)}`);
          }
        }
        const cleanup=financialServices()?.combat.pendingArenaSpawnCleanup()??[];
        for(const record of cleanup){
          const player=findBedrockPlayer(record.accountId,activeDependencies?.playerResolver);
          const entityId=player?.id??world.getDynamicProperty(`bedrock_econ:account_binding:${record.accountId}`);
          if(typeof entityId==='string'&&entityId)checkpoint?.finish(record.matchId,[entityId]);
        }
        scheduleFlush();
      } catch (err) { fail(err); }
    }, 20);
    subscriptionCleanup.push(() => system.clearRun(interval));
    subscriptionsActive = true;
  } catch (err) {
    fail(err);
    installationGeneration++;
    for (const dispose of subscriptionCleanup.splice(0)) { try { dispose(); } catch {} }
    subscriptionsActive = false;
  }
  readiness = evaluateCombatReadiness(activePlatform,activeDependencies);
  const finance=financialServices();
  if(finance)installCombatLogNative(finance,()=>activeDependencies?.combatLogPort?.isQualified===true&&isCombatSubsystemOperational());
  return {operational:isCombatSubsystemOperational(),readiness,subscriptionsInstalled:subscriptionsActive};
}

function freezeZone(zone: CombatZoneCoordinates): CombatZoneCoordinates {
  // Recursive freezing is bounded by this explicitly selected geometry schema.
  const point = (p: Coordinate3D) => Object.freeze({x:p?.x,y:p?.y,z:p?.z});
  const box = (b: BoundingBox3D) => Object.freeze({min:point(b?.min),max:point(b?.max)});
  return Object.freeze({...zone,plazaSafeBounds:box(zone.plazaSafeBounds),arenaBounds:box(zone.arenaBounds),
    ...(zone.arenaPublicBounds?{arenaPublicBounds:box(zone.arenaPublicBounds)}:{}),
    ...(zone.arenaCheckpoint?{arenaCheckpoint:point(zone.arenaCheckpoint)}:{}),
    safePlazaSpawn:point(zone.safePlazaSpawn),arenaSpectatorSpawn:point(zone.arenaSpectatorSpawn),
    ...(zone.arenaFloorSections?{arenaFloorSections:Object.freeze(zone.arenaFloorSections.map(box))}:{}),
    ...(zone.arenaFfaSpawns?{arenaFfaSpawns:Object.freeze(zone.arenaFfaSpawns.map(point))}:{}),
    ...(zone.arenaTeamSpawns?{arenaTeamSpawns:Object.freeze({team_a:Object.freeze(zone.arenaTeamSpawns.team_a.map(point)),team_b:Object.freeze(zone.arenaTeamSpawns.team_b.map(point))})}:{})});
}

// ============================================================================
// Chat Commands Handler (Honest & Unambiguous)
// ============================================================================

/**
 * Handles combat-related chat commands.
 *
 * Truthful and fail-closed:
 * When the subsystem or financial gateway is unavailable, reports truthful
 * service unavailable messages instead of opening menus with empty queues
 * or 0 coin balances.
 */
export async function handleCombatChatCommand(player: Player, command: string): Promise<boolean> {
  if(financialServices()&&await handleFinancialCommand(player,command))return true;
  const services: Record<string,string> = {
    '!arena':'Colosseum','!colosseum':'Colosseum','!bounty':'Bounty Board','!bounties':'Bounty Board',
    '!mega':'Mega Lottery','!lottery':'Mega Lottery','!slayer':'Slayer','!glory':'Glory',
  };
  const service = services[command.toLowerCase().trim()];
  if (!service) return false;
  if (player.isValid) player.sendMessage(`§c[${service}] Service unavailable: authoritative financial actions and live data are not qualified.`);
  return true;
}
