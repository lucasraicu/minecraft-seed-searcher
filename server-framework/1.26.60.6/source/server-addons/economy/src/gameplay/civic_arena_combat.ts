import { system, type Entity, type EntityDamageSource } from '@minecraft/server';
import type { ColosseumMatch } from '../core/colosseum_engine.js';
import { isInsideBoundingBox, type BoundingBox3D, type Coordinate3D } from '../runtime/combat_runtime.js';
import type { CombatZoneCoordinates } from './combat_integration.js';

export const CIVIC_ARENA_COMBAT_EVENT = 'economy:civic_arena_combat';
export const MAX_CIVIC_ARENA_MESSAGE_BYTES = 2048;
export const MAX_CIVIC_ARENA_LEASE_TICKS = 40;
export const CIVIC_ARENA_LEASE_REFRESH_TICKS = 10;

const ALLOWED_DIMENSIONS = new Set(['minecraft:overworld', 'minecraft:nether', 'minecraft:the_end']);

export interface CivicArenaFighterEntry {
  readonly entityId: string;
  readonly team: string;
}

export interface CivicArenaLeaseSyncInput {
  readonly operational: boolean;
  readonly qualified: boolean;
  readonly currentTick: number;
  readonly zone?: CombatZoneCoordinates;
  readonly match?: ColosseumMatch;
  readonly fighters: readonly CivicArenaFighterEntry[];
}

export function isPointInsideArenaPit(
  location: Coordinate3D,
  dimension: string,
  zone: Pick<CombatZoneCoordinates, 'dimension' | 'arenaBounds' | 'arenaFloorSections'>,
): boolean {
  if (!zone.dimension || dimension !== zone.dimension) return false;
  if (!isInsideBoundingBox(location, zone.arenaBounds)) return false;
  if (!zone.arenaFloorSections) return true;
  return zone.arenaFloorSections.some(section => isInsideBoundingBox(location, section));
}

export function isSafeCivicArenaMagicSource(source?: Partial<EntityDamageSource>): boolean {
  if (source?.cause !== 'magic') return false;
  const projectile = (source as { damagingProjectile?: Entity } | undefined)?.damagingProjectile;
  if (projectile) {
    const typeId = projectile.typeId;
    if (typeId !== 'minecraft:splash_potion' && typeId !== 'minecraft:lingering_potion') return false;
  }
  return true;
}

export function isSafeCivicArenaCombatSource(source?: Partial<EntityDamageSource>): boolean {
  const raw = source as { cause?: string; damagingProjectile?: Entity; isProjectile?: boolean; damagingEntity?: Entity } | undefined;
  const cause = raw?.cause;
  if (cause === 'entityAttack' && !raw?.damagingProjectile && !raw?.isProjectile) {
    return true;
  }
  if (cause === 'projectile' && (Boolean(raw?.damagingProjectile) || Boolean(raw?.isProjectile) || Boolean(raw?.damagingEntity))) {
    return true;
  }
  return false;
}

function validBox(box: BoundingBox3D | undefined): box is BoundingBox3D {
  if (!box) return false;
  const coords = [box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z];
  if (!coords.every(Number.isFinite)) return false;
  if (box.min.x >= box.max.x || box.min.y >= box.max.y || box.min.z >= box.max.z) return false;
  if (Math.max(Math.abs(box.min.x), Math.abs(box.max.x), Math.abs(box.min.z), Math.abs(box.max.z)) > 30000000) return false;
  if (box.min.y < -64 || box.max.y > 319) return false;
  if (box.max.x - box.min.x > 64 || box.max.y - box.min.y > 64 || box.max.z - box.min.z > 64) return false;
  return true;
}

function encodeSection(section: BoundingBox3D, bounds: BoundingBox3D): readonly number[] | undefined {
  if (!validBox(section)) return undefined;
  if (
    section.min.x < bounds.min.x || section.max.x > bounds.max.x ||
    section.min.y < bounds.min.y || section.max.y > bounds.max.y ||
    section.min.z < bounds.min.z || section.max.z > bounds.max.z
  ) {
    return undefined;
  }
  if (section.min.y === bounds.min.y && section.max.y === bounds.max.y) {
    return [section.min.x, section.min.z, section.max.x, section.max.z];
  }
  return [section.min.x, section.min.y, section.min.z, section.max.x, section.max.y, section.max.z];
}

/**
 * Publishes bounded, Server-trusted active arena combat leases to Land Claim
 * over `economy:civic_arena_combat` and clears them immediately when combat stops
 * or readiness degrades.
 */
export class CivicArenaCombatLeasePublisher {
  private active = false;
  private lastMatchId?: string;
  private lastSentTick = -1;
  private lastExpiresTick = -1;
  private lastSignature?: string;

  constructor(
    private readonly sessionId: string,
    private readonly sendScriptEvent: (id: string, message: string) => void = (id, msg) => system.sendScriptEvent(id, msg),
  ) {
    if (typeof sessionId !== 'string' || sessionId.length < 1 || sessionId.length > 128) {
      throw new Error('Invalid civic arena combat lease sessionId');
    }
  }

  public isActive(): boolean {
    return this.active;
  }

  public sync(input: CivicArenaLeaseSyncInput): boolean {
    if (!Number.isSafeInteger(input.currentTick) || input.currentTick < 0) {
      return false;
    }
    const { operational, qualified, currentTick, zone, match, fighters } = input;
    if (!operational || !qualified || !zone || !match || match.state !== 'ACTIVE') {
      this.clear(currentTick, match?.matchId);
      return false;
    }
    if (currentTick < this.lastSentTick) {
      return false;
    }
    if (typeof match.matchId !== 'string' || match.matchId.length < 1 || match.matchId.length > 64) {
      this.clear(currentTick);
      return false;
    }
    if (!zone.dimension || !ALLOWED_DIMENSIONS.has(zone.dimension) || !validBox(zone.arenaBounds)) {
      this.clear(currentTick, match.matchId);
      return false;
    }

    let encodedSections: Array<readonly number[]> | undefined;
    if (zone.arenaFloorSections !== undefined) {
      if (!Array.isArray(zone.arenaFloorSections) || zone.arenaFloorSections.length < 1 || zone.arenaFloorSections.length > 64) {
        this.clear(currentTick, match.matchId);
        return false;
      }
      encodedSections = [];
      for (const section of zone.arenaFloorSections) {
        const encoded = encodeSection(section, zone.arenaBounds);
        if (!encoded) {
          this.clear(currentTick, match.matchId);
          return false;
        }
        encodedSections.push(encoded);
      }
    }

    if (fighters.length < 2 || fighters.length > 8) {
      this.clear(currentTick, match.matchId);
      return false;
    }
    const seenIds = new Set<string>();
    const teams = new Set<string>();
    const fighterTuples: Array<[string, string]> = [];
    for (const fighter of fighters) {
      if (
        typeof fighter.entityId !== 'string' || fighter.entityId.length < 1 || fighter.entityId.length > 64 ||
        typeof fighter.team !== 'string' || fighter.team.length < 1 || fighter.team.length > 32 ||
        seenIds.has(fighter.entityId)
      ) {
        this.clear(currentTick, match.matchId);
        return false;
      }
      seenIds.add(fighter.entityId);
      teams.add(fighter.team);
      fighterTuples.push([fighter.entityId, fighter.team]);
    }
    if (teams.size < 2) {
      this.clear(currentTick, match.matchId);
      return false;
    }

    const bounds = [
      zone.arenaBounds.min.x, zone.arenaBounds.min.y, zone.arenaBounds.min.z,
      zone.arenaBounds.max.x, zone.arenaBounds.max.y, zone.arenaBounds.max.z,
    ];
    const signature = JSON.stringify([match.matchId, zone.dimension, bounds, encodedSections, fighterTuples]);
    const needsRefresh =
      !this.active ||
      this.lastSignature !== signature ||
      currentTick - this.lastSentTick >= CIVIC_ARENA_LEASE_REFRESH_TICKS ||
      currentTick >= this.lastExpiresTick - CIVIC_ARENA_LEASE_REFRESH_TICKS;

    if (!needsRefresh) {
      return true;
    }

    const expiresTick = currentTick + MAX_CIVIC_ARENA_LEASE_TICKS;
    const payload: Record<string, unknown> = {
      version: 1,
      action: 'ACTIVE',
      sessionId: this.sessionId,
      matchId: match.matchId,
      tick: currentTick,
      expiresTick,
      dimension: zone.dimension,
      bounds,
      ...(encodedSections ? { sections: encodedSections } : {}),
      fighters: fighterTuples,
    };
    const encoded = JSON.stringify(payload);
    if (encoded.length > MAX_CIVIC_ARENA_MESSAGE_BYTES) {
      this.clear(currentTick, match.matchId);
      return false;
    }

    this.sendScriptEvent(CIVIC_ARENA_COMBAT_EVENT, encoded);
    this.active = true;
    this.lastMatchId = match.matchId;
    this.lastSentTick = currentTick;
    this.lastExpiresTick = expiresTick;
    this.lastSignature = signature;
    return true;
  }

  public clear(currentTick: number, matchId?: string): boolean {
    if (!this.active) return false;
    const tick = Number.isSafeInteger(currentTick) && currentTick >= 0
      ? currentTick
      : Math.max(0, this.lastSentTick);
    const resolvedMatchId = matchId ?? this.lastMatchId;
    const payload: Record<string, unknown> = {
      version: 1,
      action: 'CLEAR',
      sessionId: this.sessionId,
      tick,
      ...(typeof resolvedMatchId === 'string' && resolvedMatchId.length >= 1 && resolvedMatchId.length <= 64
        ? { matchId: resolvedMatchId }
        : {}),
    };
    this.active = false;
    this.lastMatchId = undefined;
    this.lastSentTick = Math.max(this.lastSentTick, tick);
    this.lastExpiresTick = -1;
    this.lastSignature = undefined;
    try {
      this.sendScriptEvent(CIVIC_ARENA_COMBAT_EVENT, JSON.stringify(payload));
    } catch {
      return false;
    }
    return true;
  }

  public reset(): void {
    this.active = false;
    this.lastMatchId = undefined;
    this.lastSentTick = -1;
    this.lastExpiresTick = -1;
    this.lastSignature = undefined;
  }
}
