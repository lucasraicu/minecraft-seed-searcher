import {
  world,
  Player,
  Block,
  Entity,
  Dimension,
  Container,
  BlockPermutation,
  PlayerPermissionLevel
} from '@minecraft/server';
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
  structureHash?: string;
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
  getEscrowContainer(barrelIndex: number): Container | undefined;
}

let defaultLayoutConfig: BankLayoutConfig = {
  verified: false,
  name: 'default_bank',
  dimensions: { width: 33, height: 32, length: 37 },
  centroidOffset: { x: 16, y: 0, z: 18 },
  shulkers: [],
  tellers: [],
  displays: [],
  terminals: []
};

export function configureBankLayout(layout: BankLayoutConfig): void {
  defaultLayoutConfig = layout;
}

function isOperator(player: Player): boolean {
  return player.playerPermissionLevel === PlayerPermissionLevel.Operator;
}

function surveyFootprint(
  dimension: Dimension,
  origin: { x: number; y: number; z: number },
  layout: BankLayoutConfig
): { valid: boolean; reason?: string } {
  const { width, height, length } = layout.dimensions;
  const samplePoints = [
    { x: origin.x, y: origin.y, z: origin.z },
    { x: origin.x + width - 1, y: origin.y, z: origin.z },
    { x: origin.x, y: origin.y, z: origin.z + length - 1 },
    { x: origin.x + width - 1, y: origin.y, z: origin.z + length - 1 },
    { x: origin.x + Math.floor(width / 2), y: origin.y, z: origin.z + Math.floor(length / 2) },
    { x: origin.x, y: origin.y + height - 1, z: origin.z },
    { x: origin.x + width - 1, y: origin.y + height - 1, z: origin.z + length - 1 }
  ];

  for (const pt of samplePoints) {
    const b = dimension.getBlock(pt);
    if (!b) return { valid: false, reason: `Unloaded chunk at (${pt.x}, ${pt.y}, ${pt.z})` };
    if (b.isLiquid) return { valid: false, reason: `Liquid obstacle at (${pt.x}, ${pt.y}, ${pt.z})` };
  }

  for (let i = 0; i < 80; i++) {
    const vx = origin.x + 1 + (i % 16) * 2;
    const vy = origin.y - 3;
    const vz = origin.z + 1 + Math.floor(i / 16) * 2;
    const vb = dimension.getBlock({ x: vx, y: vy, z: vz });
    if (!vb) return { valid: false, reason: `Vault chunk unloaded at (${vx}, ${vy}, ${vz})` };
    if (vb.isLiquid) return { valid: false, reason: `Liquid in vault volume at (${vx}, ${vy}, ${vz})` };
    if (!vb.isAir && vb.typeId !== 'minecraft:barrel') {
      return { valid: false, reason: `Vault volume obstructed by ${vb.typeId} at (${vx}, ${vy}, ${vz})` };
    }
  }

  return { valid: true };
}

export function createBankRuntime(customLayout?: BankLayoutConfig): BankRuntime {
  function getActiveLayout(): BankLayoutConfig {
    return customLayout || defaultLayoutConfig;
  }

  let activeEngine: EconomyEngine<any> | undefined;
  const pendingPreviews = new Map<string, PlacementPreview>();
  let lastLeaderboardUpdate = 0;
  let cachedLeaderboardText = '§6§lCentral Bank Leaderboard§r\n§7No data§r';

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
    return raw === undefined ? true : (raw === true || raw === 'true');
  }

  function setMaintenance(player: Player, enabled: boolean): void {
    if (!isOperator(player)) {
      throw new Error('Operator permission required to modify maintenance mode');
    }
    world.setDynamicProperty('bedrock_econ:maintenance_mode', enabled);
  }

  function canMutate(player: Player): boolean {
    const layout = getActiveLayout();
    const state = getState();
    if (!state) return false;

    const commProp = world.getDynamicProperty('bedrock_econ:commissioned') === true;
    if (!commProp) return false;
    if (activeEngine) {
      const coreComm = activeEngine.getBankCommission();
      if (!coreComm || !coreComm.commissioned) return false;
      if (activeEngine.isFrozen()) return false;
      const diag = activeEngine.getDiagnostics();
      if (!diag.healthy || !diag.invariantHolds) return false;
    }

    if (isMaintenance()) return false;
    if (player.dimension.id !== state.dimension) return false;

    const cx = state.origin.x + layout.centroidOffset.x;
    const cz = state.origin.z + layout.centroidOffset.z;
    const dx = player.location.x - cx;
    const dz = player.location.z - cz;
    if (dx * dx + dz * dz > 48 * 48) return false;

    const vaultBlock = player.dimension.getBlock({
      x: state.origin.x + 1,
      y: state.origin.y - 3,
      z: state.origin.z + 1
    });
    if (!vaultBlock || vaultBlock.typeId !== 'minecraft:barrel') return false;

    return true;
  }

  function stallAt(block: Block): { id: string; location: { dimension: string; x: number; y: number; z: number } } | undefined {
    const layout = getActiveLayout();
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
    const layout = getActiveLayout();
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
    const layout = getActiveLayout();
    const state = getState();
    if (!state) return false;
    const cx = state.origin.x + layout.centroidOffset.x;
    const cz = state.origin.z + layout.centroidOffset.z;
    return Math.abs(player.location.x - cx) <= 2048 && Math.abs(player.location.z - cz) <= 2048;
  }

  function previewPlacement(player: Player, cx: number, cz: number): PlacementPreview {
    if (!isOperator(player)) throw new Error('Operator permission required');
    const layout = getActiveLayout();
    const originX = cx * 16 - layout.centroidOffset.x;
    const originZ = cz * 16 - layout.centroidOffset.z;
    const groundY = Math.floor(player.location.y);
    const origin = { x: originX, y: groundY, z: originZ };

    const survey = surveyFootprint(player.dimension, origin, layout);
    if (!survey.valid) {
      throw new Error(`Footprint survey rejected: ${survey.reason}`);
    }

    const token = 'prev_' + Date.now() + '_' + Math.floor(Math.random() * 1000000);
    const preview: PlacementPreview = {
      cx,
      cz,
      groundY,
      origin,
      summary: `Placement preview chunk (${cx}, ${cz}) origin (${originX}, ${groundY}, ${originZ}) size 33x32x37`,
      token,
      expiresAt: Date.now() + 60000
    };
    pendingPreviews.set(token, preview);
    return preview;
  }

  function place(player: Player, preview: PlacementPreview): void {
    if (!isOperator(player)) throw new Error('Operator permission required');
    const layout = getActiveLayout();
    const stored = pendingPreviews.get(preview.token);
    if (!stored || Date.now() > stored.expiresAt) {
      pendingPreviews.delete(preview.token);
      throw new Error('Placement token invalid or expired');
    }
    pendingPreviews.delete(preview.token);

    const freshSurvey = surveyFootprint(player.dimension, preview.origin, layout);
    if (!freshSurvey.valid) {
      throw new Error(`Fresh placement survey failed: ${freshSurvey.reason}`);
    }

    if (!layout.verified) {
      throw new Error('Placement blocked: clean verified bank asset not certified; manual template required');
    }

    const structure = world.structureManager.get(layout.name);
    if (!structure) {
      throw new Error(`Bank structure asset '${layout.name}' not found in StructureManager`);
    }
    if (
      structure.size.x !== layout.dimensions.width ||
      structure.size.y !== layout.dimensions.height ||
      structure.size.z !== layout.dimensions.length
    ) {
      throw new Error('Structure asset dimension mismatch with layout configuration');
    }

    world.structureManager.place(structure, player.dimension, preview.origin);
    register(player, preview.cx, preview.groundY, preview.cz);
  }

  function register(player: Player, cx: number, groundY: number, cz: number): void {
    if (!isOperator(player)) throw new Error('Operator permission required');
    const layout = getActiveLayout();
    if (!layout.verified) {
      throw new Error('Registration blocked: unverified bank layout');
    }
    const originX = cx * 16 - layout.centroidOffset.x;
    const originZ = cz * 16 - layout.centroidOffset.z;
    const origin = { x: originX, y: groundY, z: originZ };

    for (const stall of layout.shulkers) {
      const b = player.dimension.getBlock({
        x: origin.x + stall.x,
        y: origin.y + stall.y,
        z: origin.z + stall.z
      });
      if (!b || b.isAir) {
        throw new Error(`Registration failed: stall '${stall.id}' missing valid block`);
      }
    }

    const state: BankState = {
      cx,
      cz,
      origin,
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
    const layout = getActiveLayout();
    if (!layout.verified) {
      throw new Error('Commission blocked: bank asset layout is unverified; awaiting certified asset');
    }
    const state = getState();
    if (!state) throw new Error('Bank state must be registered before commissioning');

    const dim = world.getDimension(state.dimension);
    for (let i = 0; i < 80; i++) {
      const bx = state.origin.x + 1 + (i % 16) * 2;
      const by = state.origin.y - 3;
      const bz = state.origin.z + 1 + Math.floor(i / 16) * 2;
      const block = dim.getBlock({ x: bx, y: by, z: bz });
      if (!block) throw new Error(`Vault block at (${bx}, ${by}, ${bz}) unloaded`);
      if (block.typeId === 'minecraft:barrel') {
        const inv = block.getComponent('minecraft:inventory') as any;
        if (!inv?.container || inv.container.size !== 27) {
          throw new Error(`Vault barrel ${i} does not have a 27-slot container`);
        }
      } else if (block.isAir) {
        block.setPermutation(BlockPermutation.resolve('minecraft:barrel'));
        const inv = block.getComponent('minecraft:inventory') as any;
        if (!inv?.container || inv.container.size !== 27) {
          throw new Error(`Constructed vault barrel ${i} missing valid container`);
        }
      } else {
        throw new Error(`Vault void check failed: non-air block ${block.typeId} at (${bx}, ${by}, ${bz})`);
      }
    }

    if (activeEngine) {
      const res = activeEngine.commissionBank(
        player.name,
        state.origin,
        state.bounds,
        layout.structureHash || 'verified_bank_hash',
        state.dimension
      );
      if (!res.ok) {
        throw new Error(`Core commissionBank failed: ${res.error.message}`);
      }
    }
    world.setDynamicProperty('bedrock_econ:commissioned', true);
    world.setDynamicProperty('bedrock_econ:maintenance_mode', false);
    refreshDisplays();
  }

  function getEscrowContainer(barrelIndex: number): Container | undefined {
    if (barrelIndex < 0 || barrelIndex >= 80) return undefined;
    const state = getState();
    if (!state) return undefined;
    const dim = world.getDimension(state.dimension);
    const bx = state.origin.x + 1 + (barrelIndex % 16) * 2;
    const by = state.origin.y - 3;
    const bz = state.origin.z + 1 + Math.floor(barrelIndex / 16) * 2;
    const block = dim.getBlock({ x: bx, y: by, z: bz });
    if (!block || block.typeId !== 'minecraft:barrel') return undefined;
    const inv = block.getComponent('minecraft:inventory') as any;
    return inv?.container;
  }

  function refreshDisplays(): void {
    const state = getState();
    if (!state) return;
    const dim = world.getDimension(state.dimension);

    const now = Date.now();
    if (now - lastLeaderboardUpdate > 30000 && activeEngine) {
      lastLeaderboardUpdate = now;
      try {
        const top = activeEngine.getHologramTopAccounts();
        if (top.length === 0) {
          cachedLeaderboardText = '§6§lCentral Bank Leaderboard§r\n§7No accounts registered§r';
        } else {
          const lines = ['§6§lCentral Bank Top Accounts§r'];
          for (const a of top.slice(0, 5)) {
            lines.push(`§e#${a.rank}§r §f${a.displayName}§r: §a${a.coins} coins§r`);
          }
          cachedLeaderboardText = lines.join('\n');
        }
      } catch {
        // Preserve cached display on transient failure
      }
    }

    const layout = getActiveLayout();
    const centroid = {
      x: state.origin.x + layout.centroidOffset.x,
      y: state.origin.y,
      z: state.origin.z + layout.centroidOffset.z
    };
    const nearby = dim.getEntities({ location: centroid, maxDistance: 48 });

    for (const ent of nearby) {
      if (!ent.isValid) continue;
      if (ent.hasTag('economy:display') || ent.typeId === 'economy:display') {
        ent.nameTag = cachedLeaderboardText;
      } else if (ent.hasTag('economy:teller') || ent.typeId === 'economy:teller') {
        if (!ent.nameTag) ent.nameTag = '§b§lBank Teller§r';
      }
    }
  }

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
      for (const b of event.getImpactedBlocks()) {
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

      if (
        x < state.bounds.min.x || x > state.bounds.max.x ||
        y < state.bounds.min.y || y > state.bounds.max.y ||
        z < state.bounds.min.z || z > state.bounds.max.z
      ) {
        return;
      }

      if (y >= state.origin.y - 4 && y <= state.origin.y - 1) {
        event.cancel = true;
        return;
      }

      const stall = stallAt(event.block);
      const term = isTerminal(event.block);
      const inv = event.block.getComponent('minecraft:inventory');
      if (stall || term || inv) {
        if (!isMaintenance() || !isOperator(event.player)) {
          event.cancel = true;
        }
      }
    });

    world.beforeEvents.playerInteractWithEntity.subscribe(event => {
      const state = getState();
      if (!state || event.target.dimension.id !== state.dimension) return;
      if (event.target.hasTag('economy:display') || event.target.typeId === 'economy:display') {
        event.cancel = true;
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
    installProtection,
    getEscrowContainer
  };
}
