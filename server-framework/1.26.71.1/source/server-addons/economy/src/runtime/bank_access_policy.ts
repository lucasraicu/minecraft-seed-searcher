/**
 * Bank Access Policy & Zone Classification
 *
 * Implements approved Combined Plan section 7 bank protection policy:
 * - Zone classification: upstairs staff storage, downstairs staff quarters (local z < 14),
 *   and public lobby concourse (local z >= 14).
 * - Safe validated public concourse landing position.
 * - Strict whitelist for non-OP interactions: ONLY registered tellers, stalls,
 *   market_board, wealth_board, and job_board at registered coordinates.
 * - Gazebo lottery terminal only where owned registered zone policy allows;
 *   no blanket typeID-only authorization outside bank lineage / registered coords.
 * - Complete explosion denial inside bank bounding box (including OP),
 *   while preserving outside impacted blocks when API supports filtering.
 * - Preventive interception for movement items (pearl, chorus, wind charge) and
 *   destructive items (flint & steel, fire charge, lava bucket, etc.) before action.
 * - Truthful reactive arrival fallback for outside-launched projectiles or teleport arrivals.
 */

import type { BankState, BankLayoutConfig } from './bank.js';

export interface Coordinate3D {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type BankZone = 'outside' | 'staff_storage' | 'staff_quarters' | 'public_concourse';

export const BANNED_MOVEMENT_ITEMS: readonly string[] = [
  'minecraft:ender_pearl',
  'minecraft:chorus_fruit',
  'minecraft:wind_charge'
];

export const BANNED_DESTRUCTIVE_ITEMS: readonly string[] = [
  'minecraft:flint_and_steel',
  'minecraft:fire_charge',
  'minecraft:lava_bucket',
  'minecraft:tnt',
  'minecraft:tnt_minecart',
  'minecraft:end_crystal'
];

export const EXTRACTION_HAZARD_ITEMS: readonly string[] = [
  'minecraft:hopper',
  'minecraft:piston',
  'minecraft:sticky_piston',
  'minecraft:rail',
  'minecraft:golden_rail',
  'minecraft:detector_rail',
  'minecraft:activator_rail',
  'minecraft:hopper_minecart'
];

/** Standard wallboard coordinates relative to bank origin */
export const STANDARD_WALLBOARD_OFFSETS = {
  MARKET_BOARD: { x: 3, y: 2, z: 22 },
  WEALTH_BOARD: { x: 31, y: 2, z: 22 },
  JOB_BOARD: { x: 4, y: 3, z: 15 }
} as const;

export function isMovementItem(typeId: string): boolean {
  return BANNED_MOVEMENT_ITEMS.includes(typeId);
}

export function isDestructiveItem(typeId: string): boolean {
  return BANNED_DESTRUCTIVE_ITEMS.includes(typeId);
}

export function isExtractionHazard(typeId: string): boolean {
  return EXTRACTION_HAZARD_ITEMS.includes(typeId) || /hopper|piston|rail/.test(typeId);
}

export function isInsideBank(pos: Coordinate3D, state: BankState, isEntity = false): boolean {
  const margin = isEntity ? 1 : 0;
  return (
    pos.x >= state.bounds.min.x && pos.x <= state.bounds.max.x + margin &&
    pos.y >= state.bounds.min.y && pos.y <= state.bounds.max.y + margin &&
    pos.z >= state.bounds.min.z && pos.z <= state.bounds.max.z + margin
  );
}

export function isInsideExtractionBuffer(pos: Coordinate3D, state: BankState, buffer = 12): boolean {
  return (
    pos.x >= state.bounds.min.x - buffer && pos.x <= state.bounds.max.x + buffer &&
    pos.y >= Math.max(-64, state.bounds.min.y - buffer) && pos.y <= Math.min(319, state.bounds.max.y + buffer) &&
    pos.z >= state.bounds.min.z - buffer && pos.z <= state.bounds.max.z + buffer
  );
}

export function getSafePublicLanding(state: BankState): Coordinate3D {
  return {
    x: state.origin.x + 16.5,
    y: state.origin.y + 2,
    z: state.origin.z + 15.5
  };
}

/**
 * Classifies a 3D coordinate within the bank hierarchy:
 * - 'outside': outside bank bounding box
 * - 'staff_storage': upstairs at or above staffMinY (origin.y + 6) or vault basement
 * - 'staff_quarters': downstairs behind counter (local z < 14)
 * - 'public_concourse': downstairs public lobby (local z >= 14)
 */
export function classifyBankZone(
  pos: Coordinate3D,
  state: BankState,
  staffMinY = 6
): BankZone {
  if (!isInsideBank(pos, state, true)) {
    return 'outside';
  }

  // Upstairs storage
  if (pos.y >= state.origin.y + staffMinY) {
    return 'staff_storage';
  }

  // Basement / vault area below ground floor
  if (pos.y < state.origin.y) {
    return 'staff_storage';
  }

  // Ground floor: divide by counter plane at local z = 14
  const relZ = pos.z - state.origin.z;
  if (relZ < 14) {
    return 'staff_quarters';
  }

  return 'public_concourse';
}

/**
 * Validates whether a wallboard block is authentic and located at registered coordinates.
 * Untrusted / rogue wallboard blocks placed elsewhere fail authorization.
 * Strict exact coordinates only; no multi-cell fallback guesses.
 */
export const ALLOWED_WALLBOARD_TYPES: readonly string[] = [
  'economy:market_board',
  'economy:wealth_board',
  'economy:job_board',
  'economy:lottery_terminal',
  'minecraft:cartography_table',
  'minecraft:lectern',
  'minecraft:frame',
  'minecraft:glow_frame'
];

/**
 * Validates whether a wallboard block is authentic and located at registered coordinates.
 * Untrusted / rogue wallboard blocks placed elsewhere fail authorization.
 * Strict exact coordinates only; no multi-cell fallback guesses.
 * Registered layout must explicitly define coordinate and matching board type.
 */
export function isAuthorizedWallboard(
  block: { location: Coordinate3D; dimension: { id: string }; typeId: string },
  state: BankState,
  layout?: BankLayoutConfig
): boolean {
  if (!block?.typeId || !block.dimension?.id || block.dimension.id !== state.dimension) return false;
  if (!ALLOWED_WALLBOARD_TYPES.includes(block.typeId)) return false;

  if (!layout?.terminals || layout.terminals.length === 0) return false;

  const relX = block.location.x - state.origin.x;
  const relY = block.location.y - state.origin.y;
  const relZ = block.location.z - state.origin.z;

  const match = layout.terminals.find(t => t.x === relX && t.y === relY && t.z === relZ);
  return !!match && match.typeId === block.typeId;
}

/**
 * Validates whether a stall block is located at registered stall coordinates
 * and matches the certified stall block type.
 */
export function isAuthorizedStall(
  block: { location: Coordinate3D; dimension: { id: string }; typeId?: string },
  state: BankState,
  layout: BankLayoutConfig
): boolean {
  if (!block?.typeId || !block.dimension?.id || block.dimension.id !== state.dimension) return false;
  const relX = block.location.x - state.origin.x;
  const relY = block.location.y - state.origin.y;
  const relZ = block.location.z - state.origin.z;
  return layout.shulkers.some(s => {
    if (s.x !== relX || s.y !== relY || s.z !== relZ) return false;
    const expectedType = s.blockType ?? (layout.layoutVersion === 2 ? 'economy:market_stall' : undefined);
    if (expectedType) {
      return block.typeId === expectedType;
    }
    return typeof block.typeId === 'string' && block.typeId.includes('shulker_box');
  });
}

/**
 * Validates gazebo lottery terminal where owned registered zone policy allows.
 * Inside bank concourse or arbitrary wilderness, blanket typeID authorization is denied.
 */
export function isAuthorizedLotteryTerminal(
  block: { location: Coordinate3D; dimension: { id: string }; typeId: string },
  gazeboPolicy?: {
    dimension: string;
    origin: Coordinate3D;
    bounds: { min: Coordinate3D; max: Coordinate3D };
    terminalOffset?: Coordinate3D;
  }
): boolean {
  if (block.typeId !== 'economy:lottery_terminal') return false;
  if (!gazeboPolicy) return false;
  if (block.dimension.id !== gazeboPolicy.dimension) return false;

  if (gazeboPolicy.terminalOffset) {
    const tx = gazeboPolicy.origin.x + gazeboPolicy.terminalOffset.x;
    const ty = gazeboPolicy.origin.y + gazeboPolicy.terminalOffset.y;
    const tz = gazeboPolicy.origin.z + gazeboPolicy.terminalOffset.z;
    return block.location.x === tx && block.location.y === ty && block.location.z === tz;
  }

  const b = gazeboPolicy.bounds;
  return (
    block.location.x >= b.min.x && block.location.x <= b.max.x &&
    block.location.y >= b.min.y && block.location.y <= b.max.y &&
    block.location.z >= b.min.z && block.location.z <= b.max.z
  );
}

/**
 * Validates map monument fixtures (frames and cartography table) where registered monument policy allows.
 */
export function isAuthorizedMapMonumentFixture(
  block: { location: Coordinate3D; dimension: { id: string }; typeId: string },
  monumentPolicy?: {
    dimension: string;
    origin: Coordinate3D;
    bounds: { min: Coordinate3D; max: Coordinate3D };
  }
): boolean {
  if (!['minecraft:frame', 'minecraft:glow_frame', 'minecraft:cartography_table'].includes(block.typeId)) return false;
  if (!monumentPolicy) return false;
  if (block.dimension.id !== monumentPolicy.dimension) return false;
  const b = monumentPolicy.bounds;
  return (
    block.location.x >= b.min.x && block.location.x <= b.max.x &&
    block.location.y >= b.min.y && block.location.y <= b.max.y &&
    block.location.z >= b.min.z && block.location.z <= b.max.z
  );
}

/**
 * Validates bounty board monument fixtures (lecterns, frames, job boards) where registered monument policy allows.
 */
export function isAuthorizedBountyMonumentFixture(
  block: { location: Coordinate3D; dimension: { id: string }; typeId: string },
  bountyPolicy?: {
    dimension: string;
    origin: Coordinate3D;
    bounds: { min: Coordinate3D; max: Coordinate3D };
  }
): boolean {
  if (!['economy:job_board', 'minecraft:lectern', 'minecraft:frame', 'minecraft:glow_frame'].includes(block.typeId)) return false;
  if (!bountyPolicy) return false;
  if (block.dimension.id !== bountyPolicy.dimension) return false;
  const b = bountyPolicy.bounds;
  return (
    block.location.x >= b.min.x && block.location.x <= b.max.x &&
    block.location.y >= b.min.y && block.location.y <= b.max.y &&
    block.location.z >= b.min.z && block.location.z <= b.max.z
  );
}

/**
 * Checks whether a block interaction in bank is an authorized registered fixture.
 */
export function isAuthorizedBankFixture(
  block: { location: Coordinate3D; dimension: { id: string }; typeId: string },
  state: BankState,
  layout: BankLayoutConfig,
  gazeboPolicy?: {
    dimension: string;
    origin: Coordinate3D;
    bounds: { min: Coordinate3D; max: Coordinate3D };
    terminalOffset?: Coordinate3D;
  },
  mapMonumentPolicy?: {
    dimension: string;
    origin: Coordinate3D;
    bounds: { min: Coordinate3D; max: Coordinate3D };
  },
  bountyMonumentPolicy?: {
    dimension: string;
    origin: Coordinate3D;
    bounds: { min: Coordinate3D; max: Coordinate3D };
  }
): boolean {
  if (isAuthorizedStall(block, state, layout)) return true;
  if (isAuthorizedWallboard(block, state, layout)) return true;
  if (isAuthorizedLotteryTerminal(block, gazeboPolicy)) return true;
  if (isAuthorizedMapMonumentFixture(block, mapMonumentPolicy)) return true;
  if (isAuthorizedBountyMonumentFixture(block, bountyMonumentPolicy)) return true;
  return false;
}

/**
 * Validates whether an entity is a registered bank teller or display.
 * Rogue tellers (missing tag or wrong location) fail authorization.
 * Getter exceptions fail closed safely.
 */
export function isAuthorizedBankEntity(
  entity: {
    location: Coordinate3D;
    dimension: { id: string };
    typeId: string;
    hasTag: (t: string) => boolean;
    isValid?: boolean;
  },
  state: BankState,
  layout: BankLayoutConfig
): boolean {
  try {
    if (entity.isValid === false) return false;
    if (entity.dimension.id !== state.dimension) return false;
    if (!entity.hasTag('economy:bank')) return false;

    if (entity.typeId === 'economy:teller') {
      return layout.tellers.some(t => {
        const tx = state.origin.x + t.x;
        const ty = state.origin.y + t.y;
        const tz = state.origin.z + t.z;
        return (
          Math.abs(entity.location.x - tx) <= 1.5 &&
          Math.abs(entity.location.y - ty) <= 2.0 &&
          Math.abs(entity.location.z - tz) <= 1.5
        );
      });
    }

    if (entity.typeId === 'economy:display') {
      return layout.displays.some(d => {
        const dx = state.origin.x + d.x;
        const dy = state.origin.y + d.y;
        const dz = state.origin.z + d.z;
        return (
          Math.abs(entity.location.x - dx) <= 2.5 &&
          Math.abs(entity.location.y - dy) <= 2.5 &&
          Math.abs(entity.location.z - dz) <= 2.5
        );
      });
    }

    return false;
  } catch {
    return false;
  }
}

/**
 * Separates explosion impacted blocks into those inside the bank and those outside.
 * Denies bank destruction while preserving outside blocks for API filtering.
 */
export function filterExplosionBlocks(
  state: BankState,
  impactedBlocks: readonly Coordinate3D[]
): { inside: Coordinate3D[]; outside: Coordinate3D[] } {
  const inside: Coordinate3D[] = [];
  const outside: Coordinate3D[] = [];
  const min = state.bounds.min;
  const max = state.bounds.max;

  for (const b of impactedBlocks) {
    if (
      b.x >= min.x && b.x <= max.x &&
      b.y >= min.y && b.y <= max.y &&
      b.z >= min.z && b.z <= max.z
    ) {
      inside.push(b);
    } else {
      outside.push(b);
    }
  }

  return { inside, outside };
}
