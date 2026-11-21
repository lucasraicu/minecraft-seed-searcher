import { world, system, Player, Block, Entity, PlayerPermissionLevel } from '@minecraft/server';
import { EconomyEngine } from '../core/engine.js';

export interface BankState {
  cx: number;
  cz: number;
  origin: { x: number; y: number; z: number };
  dimension: string;
  bounds: {
    min: { x: number; y: number; z: number };
    max: { x: number; y: number; z: number };
  };
}

export interface PlacementPreview {
  cx: number;
  cz: number;
  groundY: number;
  origin: { x: number; y: number; z: number };
  summary: string;
  token: string;
  expiresAt: number;
}

export interface BankLayoutConfig {
  verified: boolean;
  name: string;
  dimensions: { width: number; height: number; length: number };
  centroidOffset: { x: number; y: number; z: number };
  shulkers: Array<{ id: string; x: number; y: number; z: number }>;
  tellers: Array<{ typeId: string; x: number; y: number; z: number }>;
  displays: Array<{ typeId: string; x: number; y: number; z: number }>;
  terminals: Array<{ typeId: string; x: number; y: number; z: number }>;
}

export interface BankRuntime {
  getState(): BankState | undefined;
  isMaintenance(): boolean;
  setMaintenance(player: Player, enabled: boolean): void;
  canMutate(player: Player): boolean;
  stallAt(block: Block): { id: string; location: { dimension: string; x: number; y: number; z: number } } | undefined;
  isTerminal(block: Block): boolean;
  isTeller(entity: Entity): boolean;
  cardAllowed(player: Player): boolean;
  previewPlacement(player: Player, cx: number, cz: number): PlacementPreview;
  place(player: Player, preview: PlacementPreview): void;
  register(player: Player, cx: number, groundY: number, cz: number): void;
  commission(player: Player, claimConfirmed: boolean): void;
  refreshDisplays(): void;
  setEngine(engine: EconomyEngine<any>): void;
  installProtection(): void;
}

export function createBankRuntime(customLayout?: BankLayoutConfig): BankRuntime {
  let layout: BankLayoutConfig = customLayout || {
    verified: false,
    name: 'default_bank',
    dimensions: { width: 33, height: 32, length: 37 },
    centroidOffset: { x: 16, y: 0, z: 18 },
    shulkers: [],
    tellers: [],
    displays: [],
    terminals: []
  };

  let activeEngine: EconomyEngine<any> | undefined;
  const pendingPreviews = new Map<string, PlacementPreview>();

  function isOperator(player: Player): boolean {
    return player.playerPermissionLevel === PlayerPermissionLevel.Operator;
  }

  function getState(): BankState | undefined {
    const raw = world.getDynamicProperty('bedrock_econ:bank_state') as string | undefined;
    if (!raw) return undefined;
    try {
      return JSON.parse(raw) as BankState;
    } catch {
      return undefined;
    }
  }

  function isMaintenance(): boolean {
    const raw = world.getDynamicProperty('bedrock_econ:maintenance_mode');
    return raw === true || raw === 'true';
  }

  function setMaintenance(player: Player, enabled: boolean): void {
    if (!isOperator(player)) {
      throw new Error('Operator permission required to modify maintenance mode');
    }
    world.setDynamicProperty('bedrock_econ:maintenance_mode', enabled);
  }

  function canMutate(player: Player): boolean {
    const state = getState();
    if (!state) return false;
    const commissioned = world.getDynamicProperty('bedrock_econ:commissioned') === true;
    if (!commissioned) return false;
    if (isMaintenance()) return false;
    if (player.dimension.id !== state.dimension) return false;

    const cx = state.origin.x + layout.centroidOffset.x;
    const cz = state.origin.z + layout.centroidOffset.z;
    const dx = player.location.x - cx;
    const dz = player.location.z - cz;
    if (dx * dx + dz * dz > 48 * 48) return false;

    const vaultBlock = player.dimension.getBlock({
      x: state.origin.x + 2,
      y: state.origin.y - 3,
      z: state.origin.z + 2
    });
    if (!vaultBlock) return false;

    if (activeEngine) {
      const diag = activeEngine.getDiagnostics();
      if (!diag.healthy) return false;
    }
    return true;
  }

  function stallAt(block: Block): { id: string; location: { dimension: string; x: number; y: number; z: number } } | undefined {
    const state = getState();
    if (!state || block.dimension.id !== state.dimension) return undefined;
    const relX = block.location.x - state.origin.x;
    const relY = block.location.y - state.origin.y;
    const relZ = block.location.z - state.origin.z;
    const match = layout.shulkers.find(s => s.x === relX && s.y === relY && s.z === relZ);
    if (!match) return undefined;
    return {
      id: match.id,
      location: { dimension: state.dimension, x: block.location.x, y: block.location.y, z: block.location.z }
    };
  }

  function isTerminal(block: Block): boolean {
    const state = getState();
    if (!state || block.dimension.id !== state.dimension) return false;
    const relX = block.location.x - state.origin.x;
    const relY = block.location.y - state.origin.y;
    const relZ = block.location.z - state.origin.z;
    return layout.terminals.some(t => t.x === relX && t.y === relY && t.z === relZ);
  }

  function isTeller(entity: Entity): boolean {
    return entity.typeId === 'economy:teller' || entity.hasTag('economy:teller');
  }

  function cardAllowed(player: Player): boolean {
    if (player.dimension.id !== 'minecraft:overworld') return false;
    const state = getState();
    if (!state) return false;
    const cx = state.origin.x + layout.centroidOffset.x;
    const cz = state.origin.z + layout.centroidOffset.z;
    return Math.abs(player.location.x - cx) <= 1024 && Math.abs(player.location.z - cz) <= 1024;
  }

  function previewPlacement(player: Player, cx: number, cz: number): PlacementPreview {
    if (!isOperator(player)) throw new Error('Operator permission required');
    const originX = cx * 16 - layout.centroidOffset.x;
    const originZ = cz * 16 - layout.centroidOffset.z;
    const groundY = Math.floor(player.location.y);
    const token = 'prev_' + Date.now() + '_' + Math.floor(Math.random() * 1000000);
    const preview: PlacementPreview = {
      cx,
      cz,
      groundY,
      origin: { x: originX, y: groundY, z: originZ },
      summary: `Placement preview at chunk (${cx}, ${cz}), origin (${originX}, ${groundY}, ${originZ}), footprint 33x37x32`,
      token,
      expiresAt: Date.now() + 60000
    };
    pendingPreviews.set(token, preview);
    return preview;
  }

  function place(player: Player, preview: PlacementPreview): void {
    if (!isOperator(player)) throw new Error('Operator permission required');
    const stored = pendingPreviews.get(preview.token);
    if (!stored || Date.now() > stored.expiresAt) {
      throw new Error('Placement token invalid or expired');
    }
    pendingPreviews.delete(preview.token);
    if (!layout.verified) {
      throw new Error('Placement blocked: clean verified bank asset not certified; manual template required');
    }
    register(player, preview.cx, preview.groundY, preview.cz);
  }

  function register(player: Player, cx: number, groundY: number, cz: number): void {
    if (!isOperator(player)) throw new Error('Operator permission required');
    if (!layout.verified) {
      throw new Error('Registration blocked: unverified bank layout');
    }
    const originX = cx * 16 - layout.centroidOffset.x;
    const originZ = cz * 16 - layout.centroidOffset.z;
    const state: BankState = {
      cx,
      cz,
      origin: { x: originX, y: groundY, z: originZ },
      dimension: player.dimension.id,
      bounds: {
        min: { x: originX, y: groundY - 4, z: originZ },
        max: {
          x: originX + layout.dimensions.width - 1,
          y: groundY + layout.dimensions.height - 1,
          z: originZ + layout.dimensions.length - 1
        }
      }
    };
    world.setDynamicProperty('bedrock_econ:bank_state', JSON.stringify(state));
  }

  function commission(player: Player, claimConfirmed: boolean): void {
    if (!isOperator(player)) throw new Error('Operator permission required');
    if (!claimConfirmed) {
      throw new Error('Commission requires explicit confirmation of manual external claim for uncancellable hazards');
    }
    if (!layout.verified) {
      throw new Error('Commission blocked: bank asset layout is unverified; awaiting certified asset');
    }
    const state = getState();
    if (!state) throw new Error('Bank state must be registered before commissioning');
    world.setDynamicProperty('bedrock_econ:commissioned', true);
  }

  function refreshDisplays(): void {}

  function setEngine(engine: EconomyEngine<any>): void {
    activeEngine = engine;
  }

  function installProtection(): void {
    world.beforeEvents.playerBreakBlock.subscribe(event => {
      const state = getState();
      if (!state || event.block.dimension.id !== state.dimension) return;
      const { x, y, z } = event.block.location;
      if (
        x >= state.bounds.min.x && x <= state.bounds.max.x &&
        y >= state.bounds.min.y && y <= state.bounds.max.y &&
        z >= state.bounds.min.z && z <= state.bounds.max.z
      ) {
        if (!isMaintenance() || !isOperator(event.player)) {
          event.cancel = true;
        }
      }
    });

    world.beforeEvents.explosion.subscribe(event => {
      const state = getState();
      if (!state || event.dimension.id !== state.dimension) return;
      const min = state.bounds.min;
      const max = state.bounds.max;
      const affected = event.getImpactedBlocks();
      for (const b of affected) {
        if (b.x >= min.x && b.x <= max.x && b.y >= min.y && b.y <= max.y && b.z >= min.z && b.z <= max.z) {
          event.cancel = true;
          return;
        }
      }
    });

    world.beforeEvents.playerInteractWithBlock.subscribe(event => {
      const state = getState();
      if (!state || event.block.dimension.id !== state.dimension) return;
      const { x, y, z } = event.block.location;
      if (y <= state.origin.y - 1 && y >= state.origin.y - 4) {
        if (x >= state.origin.x && x < state.origin.x + layout.dimensions.width &&
            z >= state.origin.z && z < state.origin.z + layout.dimensions.length) {
          event.cancel = true;
        }
      }
    });
  }

  return {
    getState,
    isMaintenance,
    setMaintenance,
    canMutate,
    stallAt,
    isTerminal,
    isTeller,
    cardAllowed,
    previewPlacement,
    place,
    register,
    commission,
    refreshDisplays,
    setEngine,
    installProtection
  };
}
