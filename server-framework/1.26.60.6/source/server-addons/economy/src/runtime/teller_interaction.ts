import { world, PlayerPermissionLevel, type Block, type Entity, type Player } from '@minecraft/server';
import type { BankLayoutConfig, BankState } from './bank.js';
import {
  classifyBankZone,
  isDestructiveItem,
  isExtractionHazard,
  isMovementItem,
} from './bank_access_policy.js';

export type TellerWindowHitPart =
  | 'center_pane'
  | 'left_pane'
  | 'right_pane'
  | 'counter'
  | 'stair';

export interface TellerWindowMatch {
  readonly slotIndex: number;
  readonly part: TellerWindowHitPart;
  readonly teller: Entity;
}

export interface ResolveTellerWindowOptions {
  readonly block: Block;
  readonly player: Player;
  readonly itemStack?: { readonly typeId?: string };
  readonly state: BankState | undefined;
  readonly layout: BankLayoutConfig;
  readonly stateMatchesLayout: (state: BankState) => boolean;
  readonly isMaintenance: () => boolean;
  readonly isTeller: (entity: Entity) => boolean;
  readonly canUseTeller: (player: Player) => boolean;
}

interface WindowTargetSpec {
  readonly part: TellerWindowHitPart;
  readonly dx: number;
  readonly y: number;
  readonly z: number;
  readonly typeId: string;
}

/**
 * Exact v2 teller-window block targets relative to each slot's floor(x)
 * and bank origin. Behind-counter z=13 cells (birch_slab at y=1,
 * light_weighted_pressure_plate at y=2) are intentionally not required to be air.
 */
const V2_WINDOW_HITS: readonly WindowTargetSpec[] = [
  { part: 'center_pane', dx: 0, y: 3, z: 14, typeId: 'minecraft:white_stained_glass_pane' },
  { part: 'left_pane', dx: -1, y: 2, z: 14, typeId: 'minecraft:white_stained_glass_pane' },
  { part: 'right_pane', dx: 1, y: 2, z: 14, typeId: 'minecraft:white_stained_glass_pane' },
  { part: 'counter', dx: 0, y: 1, z: 14, typeId: 'minecraft:quartz_block' },
  { part: 'stair', dx: 0, y: 1, z: 15, typeId: 'minecraft:quartz_stairs' },
];

const MAX_BLOCK_REACH_SQ = 36;
const MAX_TELLER_REACH_SQ = 64;

/** Returns true when the active layout describes the v2 bank geometry. */
export function isV2TellerLayout(layout: BankLayoutConfig): boolean {
  return (
    layout.layoutVersion === 2 ||
    layout.name === 'economy:bank_empty' ||
    layout.enforceStateBinding === true
  );
}

/** Checks bank held-item policy for items that must not fall back into teller UI. */
export function isRestrictedTellerHeldItem(
  player: Player,
  itemStack?: { readonly typeId?: string }
): boolean {
  const typeId = itemStack?.typeId;
  if (!typeId) return false;
  if (typeId === 'economy:admin_tool') return true;
  if (
    isDestructiveItem(typeId) ||
    isExtractionHazard(typeId) ||
    typeId === 'minecraft:hopper_minecart'
  ) {
    return true;
  }
  if (player.playerPermissionLevel !== PlayerPermissionLevel.Operator && isMovementItem(typeId)) {
    return true;
  }
  return false;
}

/**
 * Resolves an exact v2 registered teller-window block hit to its matching live teller slot.
 * Fails closed on missing/mismatched state, wrong side, out-of-range reach, sneak/repair,
 * restricted held items, altered window material, or absent slot teller.
 */
export function resolveTellerWindowBlock(
  opts: ResolveTellerWindowOptions
): TellerWindowMatch | undefined {
  try {
    const {
      block,
      player,
      itemStack,
      state,
      layout,
      stateMatchesLayout,
      isMaintenance,
      isTeller,
      canUseTeller,
    } = opts;

    if (!player || !player.isValid || !block?.typeId || !block.dimension?.id || !player.dimension?.id) {
      return undefined;
    }
    if (!state || !stateMatchesLayout(state)) return undefined;
    if (!isV2TellerLayout(layout) || !Array.isArray(layout.tellers) || layout.tellers.length === 0) {
      return undefined;
    }
    if (block.dimension.id !== state.dimension || player.dimension.id !== state.dimension) {
      return undefined;
    }

    if ((player as { isSneaking?: boolean }).isSneaking === true) return undefined;
    if (player.playerPermissionLevel === PlayerPermissionLevel.Operator && isMaintenance()) {
      return undefined;
    }
    if (isRestrictedTellerHeldItem(player, itemStack)) return undefined;

    const staffMinY = layout.staffMinY ?? 6;
    if (classifyBankZone(player.location, state, staffMinY) !== 'public_concourse') {
      return undefined;
    }
    if (player.location.z < state.origin.z + 15) return undefined;
    if (player.location.y < state.origin.y + 0.5 || player.location.y > state.origin.y + 3.5) {
      return undefined;
    }

    const blockDistSq =
      (player.location.x - (block.location.x + 0.5)) ** 2 +
      (player.location.y - (block.location.y + 0.5)) ** 2 +
      (player.location.z - (block.location.z + 0.5)) ** 2;
    if (blockDistSq > MAX_BLOCK_REACH_SQ) return undefined;

    const relX = block.location.x - state.origin.x;
    const relY = block.location.y - state.origin.y;
    const relZ = block.location.z - state.origin.z;
    if (!Number.isInteger(relX) || !Number.isInteger(relY) || !Number.isInteger(relZ)) {
      return undefined;
    }

    let matchedSlot = -1;
    let matchedPart: TellerWindowHitPart | undefined;
    let matchedCx = 0;

    for (let i = 0; i < layout.tellers.length; i++) {
      const t = layout.tellers[i];
      if (t.typeId !== 'economy:teller' || Math.floor(t.y) !== 1 || Math.floor(t.z) !== 12) {
        continue;
      }
      const cx = Math.floor(t.x);
      const hit = V2_WINDOW_HITS.find(
        entry =>
          relX === cx + entry.dx &&
          relY === entry.y &&
          relZ === entry.z &&
          block.typeId === entry.typeId
      );
      if (hit) {
        matchedSlot = i;
        matchedPart = hit.part;
        matchedCx = cx;
        break;
      }
    }
    if (matchedSlot < 0 || !matchedPart) return undefined;

    const dim = world.getDimension(state.dimension);
    if (!dim) return undefined;

    const gap = dim.getBlock({
      x: state.origin.x + matchedCx,
      y: state.origin.y + 2,
      z: state.origin.z + 14,
    });
    if (!gap || gap.typeId !== 'minecraft:air' || gap.isAir === false) return undefined;

    for (const entry of V2_WINDOW_HITS) {
      const cell = dim.getBlock({
        x: state.origin.x + matchedCx + entry.dx,
        y: state.origin.y + entry.y,
        z: state.origin.z + entry.z,
      });
      if (!cell || cell.typeId !== entry.typeId) return undefined;
    }

    const tellerSpec = layout.tellers[matchedSlot];
    const tx = state.origin.x + tellerSpec.x;
    const ty = state.origin.y + tellerSpec.y;
    const tz = state.origin.z + tellerSpec.z;
    const liveTeller = dim
      .getEntities({ type: 'economy:teller', tags: ['economy:bank'] })
      .find(entity => {
        if (!isTeller(entity)) return false;
        if (layout.tellers.some((_, j) => j !== matchedSlot && entity.hasTag(`economy:teller_slot_${j}`))) {
          return false;
        }
        const loc = entity.location;
        return (
          Math.abs(loc.x - tx) <= 1.5 &&
          Math.abs(loc.y - ty) <= 2.0 &&
          Math.abs(loc.z - tz) <= 1.5
        );
      });
    if (!liveTeller) return undefined;

    const tellerDistSq =
      (player.location.x - liveTeller.location.x) ** 2 +
      (player.location.y - liveTeller.location.y) ** 2 +
      (player.location.z - liveTeller.location.z) ** 2;
    if (tellerDistSq > MAX_TELLER_REACH_SQ) return undefined;

    if (!canUseTeller(player)) return undefined;

    return { slotIndex: matchedSlot, part: matchedPart, teller: liveTeller };
  } catch {
    return undefined;
  }
}
