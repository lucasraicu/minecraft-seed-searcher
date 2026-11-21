import {
  world,
  system,
  Player,
  Block,
  Entity,
  Dimension,
  Container,
  BlockPermutation,
  PlayerPermissionLevel,
  BlockInventoryComponent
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
  name: 'economy:bank',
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
  if (dimension.id !== 'minecraft:overworld') {
    return { valid: false, reason: 'Bank can only be placed in minecraft:overworld' };
  }
  const { width, height, length } = layout.dimensions;
  const buffer = 2;
  const minY = origin.y - 4 - buffer;
  const maxY = origin.y + height - 1 + buffer;
  if (minY < -64 || maxY > 319) {
    return { valid: false, reason: `Bank bounds [${minY}, ${maxY}] exceed Overworld height limits [-64, 319]` };
  }
  if (
    Math.abs(origin.x) > 30000000 ||
    Math.abs(origin.z) > 30000000 ||
    Math.abs(origin.x + width) > 30000000 ||
    Math.abs(origin.z + length) > 30000000
  ) {
    return { valid: false, reason: 'Bank bounds exceed world border limits' };
  }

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
      return { valid: false, reason: `Vault volume obstructed by ${vb.typeId} at (${vx}, ${vy}, ${vz}). Manual vault preparation required.` };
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
  let cachedLeaderboardText = '§6§lCentral Bank Status§r\n§7Awaiting core data§r';
  let reconciliationIntervalId: number | undefined;

  function getState(): BankState | undefined {
    const raw = world.getDynamicProperty('bedrock_econ:bank_state') as string | undefined;
    if (raw === undefined || raw === null || raw === '') return undefined;
    let parsed: any;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('Bank state dynamic property corrupted: invalid JSON syntax');
    }
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      typeof parsed.cx !== 'number' ||
      !Number.isInteger(parsed.cx) ||
      typeof parsed.cz !== 'number' ||
      !Number.isInteger(parsed.cz) ||
      typeof parsed.dimension !== 'string' ||
      parsed.dimension !== 'minecraft:overworld' ||
      !parsed.origin ||
      typeof parsed.origin.x !== 'number' ||
      typeof parsed.origin.y !== 'number' ||
      typeof parsed.origin.z !== 'number' ||
      !parsed.bounds ||
      !parsed.bounds.min ||
      !parsed.bounds.max ||
      typeof parsed.bounds.min.x !== 'number' ||
      typeof parsed.bounds.min.y !== 'number' ||
      typeof parsed.bounds.min.z !== 'number' ||
      typeof parsed.bounds.max.x !== 'number' ||
      typeof parsed.bounds.max.y !== 'number' ||
      typeof parsed.bounds.max.z !== 'number' ||
      parsed.bounds.min.x > parsed.bounds.max.x ||
      parsed.bounds.min.y > parsed.bounds.max.y ||
      parsed.bounds.min.z > parsed.bounds.max.z
    ) {
      throw new Error('Bank state dynamic property corrupted: schema validation failed');
    }
    return parsed as BankState;
  }

  function isMaintenance(): boolean {
    const comm = world.getDynamicProperty('bedrock_econ:commissioned') === true;
    if (!comm) return true;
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

    const ploc = player.location;
    const cx = state.cx;
    const cz = state.cz;
    const dx = ploc.x - cx;
    const dz = ploc.z - cz;
    if (dx * dx + dz * dz > 48 * 48) return false;

    if (ploc.y < state.bounds.min.y - 2 || ploc.y > state.bounds.max.y + 4) {
      return false;
    }

    for (let i = 0; i < 80; i++) {
      const vx = state.origin.x + 1 + (i % 16) * 2;
      const vy = state.origin.y - 3;
      const vz = state.origin.z + 1 + Math.floor(i / 16) * 2;
      const vb = player.dimension.getBlock({ x: vx, y: vy, z: vz });
      if (!vb || vb.typeId !== 'minecraft:barrel') return false;
    }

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
    if (!entity || !entity.isValid) return false;
    if (entity.typeId !== 'economy:teller') return false;
    if (!entity.hasTag('economy:bank')) return false;
    const state = getState();
    if (!state) return false;
    if (entity.dimension.id !== state.dimension) return false;
    const layout = getActiveLayout();
    const loc = entity.location;
    return layout.tellers.some(t => {
      const tx = state.origin.x + t.x;
      const ty = state.origin.y + t.y;
      const tz = state.origin.z + t.z;
      return (
        Math.abs(loc.x - tx) <= 1.5 &&
        Math.abs(loc.y - ty) <= 2.0 &&
        Math.abs(loc.z - tz) <= 1.5
      );
    });
  }

  function cardAllowed(player: Player): boolean {
    if (player.dimension.id !== 'minecraft:overworld') return false;
    const state = getState();
    if (!state) return false;
    const cx = state.cx;
    const cz = state.cz;
    return Math.abs(player.location.x - cx) <= 1024 && Math.abs(player.location.z - cz) <= 1024;
  }

  function previewPlacement(player: Player, cx: number, cz: number): PlacementPreview {
    if (!isOperator(player)) throw new Error('Operator permission required');
    if (player.dimension.id !== 'minecraft:overworld') {
      throw new Error('Bank placement only allowed in minecraft:overworld');
    }
    if (!Number.isInteger(cx) || !Number.isInteger(cz)) {
      throw new Error('Centroid coordinates CX and CZ must be finite integers');
    }
    const groundY = Math.floor(player.location.y);
    if (!Number.isInteger(groundY)) {
      throw new Error('Player ground Y must be a finite integer');
    }

    const layout = getActiveLayout();
    const originX = cx - layout.centroidOffset.x;
    const originZ = cz - layout.centroidOffset.z;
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
      summary: `Placement preview centroid (${cx}, ${cz}) origin (${originX}, ${groundY}, ${originZ}) size ${layout.dimensions.width}x${layout.dimensions.height}x${layout.dimensions.length}`,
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

    const assetId = 'economy:bank';
    const structure = world.structureManager.get(assetId) ?? world.structureManager.get(layout.name);
    if (!structure) {
      throw new Error(`Bank structure asset '${assetId}' not found in StructureManager`);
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
    if (player.dimension.id !== 'minecraft:overworld') {
      throw new Error('Bank registration only allowed in minecraft:overworld');
    }
    if (!Number.isInteger(cx) || !Number.isInteger(groundY) || !Number.isInteger(cz)) {
      throw new Error('Centroid coordinates and ground Y must be finite integers');
    }

    const existingState = getState();
    const isCommissioned = world.getDynamicProperty('bedrock_econ:commissioned') === true;
    if (existingState || isCommissioned) {
      throw new Error('Registration blocked: existing commissioned bank or state already present; replacement is currently unsupported');
    }

    const layout = getActiveLayout();
    if (!layout.verified) {
      throw new Error('Registration blocked: unverified bank layout');
    }

    const originX = cx - layout.centroidOffset.x;
    const originZ = cz - layout.centroidOffset.z;
    const origin = { x: originX, y: groundY, z: originZ };

    const survey = surveyFootprint(player.dimension, origin, layout);
    if (!survey.valid) {
      throw new Error(`Registration footprint validation failed: ${survey.reason}`);
    }

    for (const stall of layout.shulkers) {
      const b = player.dimension.getBlock({
        x: origin.x + stall.x,
        y: origin.y + stall.y,
        z: origin.z + stall.z
      });
      if (!b || !b.typeId.includes('shulker_box')) {
        throw new Error(`Registration failed: stall '${stall.id}' at (${origin.x + stall.x}, ${origin.y + stall.y}, ${origin.z + stall.z}) must be a valid shulker box (found ${b?.typeId ?? 'unloaded'})`);
      }
    }

    for (const term of layout.terminals) {
      const b = player.dimension.getBlock({
        x: origin.x + term.x,
        y: origin.y + term.y,
        z: origin.z + term.z
      });
      if (!b) {
        throw new Error(`Registration failed: terminal at (${origin.x + term.x}, ${origin.y + term.y}, ${origin.z + term.z}) chunk unloaded`);
      }
      if (term.typeId && b.typeId !== term.typeId) {
        throw new Error(`Registration failed: terminal at (${origin.x + term.x}, ${origin.y + term.y}, ${origin.z + term.z}) expected ${term.typeId}, found ${b.typeId}`);
      }
    }

    const buffer = 2;
    const state: BankState = {
      cx,
      cz,
      origin,
      dimension: player.dimension.id,
      bounds: {
        min: {
          x: originX - buffer,
          y: groundY - 4 - buffer,
          z: originZ - buffer
        },
        max: {
          x: originX + layout.dimensions.width - 1 + buffer,
          y: groundY + layout.dimensions.height - 1 + buffer,
          z: originZ + layout.dimensions.length - 1 + buffer
        }
      }
    };
    world.setDynamicProperty('bedrock_econ:bank_state', JSON.stringify(state));
    world.setDynamicProperty('bedrock_econ:maintenance_mode', true);
  }

  function commission(player: Player, claimConfirmed: boolean): void {
    if (!isOperator(player)) throw new Error('Operator permission required');
    if (!claimConfirmed) {
      throw new Error('Commission requires explicit confirmation of manual external claim for uncancellable hazards (placement, fire, piston, fluids)');
    }
    const layout = getActiveLayout();
    if (!layout.verified) {
      throw new Error('Commission blocked: bank asset layout is unverified; awaiting certified asset');
    }
    if (!layout.structureHash || typeof layout.structureHash !== 'string' || layout.structureHash.trim() === '') {
      throw new Error('Commission blocked: verified non-empty structureHash required in layout configuration');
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
        const inv = block.getComponent('minecraft:inventory') as BlockInventoryComponent | undefined;
        if (!inv?.container || inv.container.size !== 27) {
          throw new Error(`Vault barrel ${i} does not have a 27-slot container`);
        }
        if (inv.container.emptySlotsCount !== 27) {
          throw new Error(`Vault barrel ${i} at (${bx}, ${by}, ${bz}) is not empty; existing stock overwrites prohibited`);
        }
      } else if (block.isAir) {
        block.setPermutation(BlockPermutation.resolve('minecraft:barrel'));
        const inv = block.getComponent('minecraft:inventory') as BlockInventoryComponent | undefined;
        if (!inv?.container || inv.container.size !== 27) {
          throw new Error(`Constructed vault barrel ${i} missing valid 27-slot container`);
        }
      } else {
        throw new Error(
          `Vault position ${i} obstructed by non-air block ${block.typeId} at (${bx}, ${by}, ${bz}). Manual vault preparation required: clear terrain before commissioning (automatic excavation disabled).`
        );
      }
    }

    if (activeEngine) {
      const res = activeEngine.commissionBank(
        player.name,
        state.origin,
        state.bounds,
        layout.structureHash,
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
    const inv = block.getComponent('minecraft:inventory') as BlockInventoryComponent | undefined;
    return inv?.container;
  }

  function updateLeaderboardCache(force = false): void {
    const now = Date.now();
    if (!force && now - lastLeaderboardUpdate < 5000) return;
    if (!activeEngine) return;
    lastLeaderboardUpdate = now;
    try {
      const top = activeEngine.getHologramTopAccounts();
      const diag = activeEngine.getDiagnostics();
      const lines = [
        '§6§lCentral Bank Status§r',
        `§7Circulation: §e${diag.totalCoins ?? 0} §7| Reserve: §b${diag.reserveDiamonds ?? 0} §r`
      ];
      if (!top || top.length === 0) {
        lines.push('§7No accounts registered§r');
      } else {
        lines.push('§e-- Top Accounts --§r');
        for (const a of top.slice(0, 3)) {
          lines.push(`§e#${a.rank} §f${a.displayName}§r: §a${a.coins} coins§r`);
        }
      }
      cachedLeaderboardText = lines.join('\n');
    } catch {
      // Preserve cached display on transient failure
    }
  }

  function reconcileEntitiesAndDisplays(): void {
    let state: BankState | undefined;
    try {
      state = getState();
    } catch {
      return;
    }
    if (!state) return;

    let dim: Dimension;
    try {
      dim = world.getDimension(state.dimension);
    } catch {
      return;
    }
    if (!dim) return;

    updateLeaderboardCache();

    const layout = getActiveLayout();
    const centroid = {
      x: state.origin.x + layout.centroidOffset.x,
      y: state.origin.y,
      z: state.origin.z + layout.centroidOffset.z
    };

    let nearbyEntities: Entity[] = [];
    try {
      nearbyEntities = dim.getEntities({ location: centroid, maxDistance: 48 });
    } catch {
      return;
    }

    for (let i = 0; i < layout.tellers.length; i++) {
      const tellerSpec = layout.tellers[i];
      const targetLoc = {
        x: state.origin.x + tellerSpec.x,
        y: state.origin.y + tellerSpec.y,
        z: state.origin.z + tellerSpec.z
      };

      const blockCheck = dim.getBlock({
        x: Math.floor(targetLoc.x),
        y: Math.floor(targetLoc.y),
        z: Math.floor(targetLoc.z)
      });
      if (!blockCheck) continue;

      const matching = nearbyEntities.filter(e =>
        e.isValid &&
        e.typeId === tellerSpec.typeId &&
        e.hasTag('economy:bank') &&
        Math.abs(e.location.x - targetLoc.x) <= 2.5 &&
        Math.abs(e.location.z - targetLoc.z) <= 2.5
      );

      if (matching.length === 0) {
        try {
          const spawned = dim.spawnEntity(tellerSpec.typeId, targetLoc);
          spawned.addTag('economy:bank');
          spawned.addTag('economy:teller');
          spawned.nameTag = '§b§lBank Teller§r';
        } catch {
          // Diagnostic safe ignore
        }
      } else {
        const primary = matching[0];
        const distSq =
          (primary.location.x - targetLoc.x) ** 2 +
          (primary.location.y - targetLoc.y) ** 2 +
          (primary.location.z - targetLoc.z) ** 2;
        if (distSq > 0.05) {
          try {
            primary.teleport(targetLoc);
          } catch {
            // Anchor safe catch
          }
        }
        if (primary.nameTag !== '§b§lBank Teller§r') {
          primary.nameTag = '§b§lBank Teller§r';
        }

        for (let j = 1; j < matching.length; j++) {
          try {
            matching[j].remove();
          } catch {
            // Safe removal of owned duplicates
          }
        }
      }
    }

    for (let i = 0; i < layout.displays.length; i++) {
      const dispSpec = layout.displays[i];
      const targetLoc = {
        x: state.origin.x + dispSpec.x,
        y: state.origin.y + dispSpec.y,
        z: state.origin.z + dispSpec.z
      };

      const blockCheck = dim.getBlock({
        x: Math.floor(targetLoc.x),
        y: Math.floor(targetLoc.y),
        z: Math.floor(targetLoc.z)
      });
      if (!blockCheck) continue;

      const matching = nearbyEntities.filter(e =>
        e.isValid &&
        e.typeId === dispSpec.typeId &&
        e.hasTag('economy:bank') &&
        Math.abs(e.location.x - targetLoc.x) <= 2.5 &&
        Math.abs(e.location.z - targetLoc.z) <= 2.5
      );

      if (matching.length === 0) {
        try {
          const spawned = dim.spawnEntity(dispSpec.typeId, targetLoc);
          spawned.addTag('economy:bank');
          spawned.addTag('economy:display');
          spawned.nameTag = cachedLeaderboardText;
        } catch {
          // Diagnostic safe ignore
        }
      } else {
        const primary = matching[0];
        primary.nameTag = cachedLeaderboardText;
        const distSq =
          (primary.location.x - targetLoc.x) ** 2 +
          (primary.location.y - targetLoc.y) ** 2 +
          (primary.location.z - targetLoc.z) ** 2;
        if (distSq > 0.05) {
          try {
            primary.teleport(targetLoc);
          } catch {
            // Anchor safe catch
          }
        }

        for (let j = 1; j < matching.length; j++) {
          try {
            matching[j].remove();
          } catch {
            // Safe removal of owned duplicates
          }
        }
      }
    }
  }

  function refreshDisplays(): void {
    updateLeaderboardCache(true);
    reconcileEntitiesAndDisplays();
  }

  function setEngine(engine: EconomyEngine<any>): void {
    activeEngine = engine;
  }

  function installProtection(): void {
    if (reconciliationIntervalId === undefined) {
      reconciliationIntervalId = system.runInterval(() => {
        try {
          reconcileEntitiesAndDisplays();
        } catch {
          // Limited diagnostic safe handle
        }
      }, 600);
    }

    world.beforeEvents.playerBreakBlock.subscribe(event => {
      let state: BankState | undefined;
      try {
        state = getState();
      } catch {
        event.cancel = true;
        return;
      }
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
      let state: BankState | undefined;
      try {
        state = getState();
      } catch {
        event.cancel = true;
        return;
      }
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
      let state: BankState | undefined;
      try {
        state = getState();
      } catch {
        event.cancel = true;
        return;
      }
      if (!state || event.block.dimension.id !== state.dimension) return;
      const { x, y, z } = event.block.location;

      if (
        x < state.bounds.min.x || x > state.bounds.max.x ||
        y < state.bounds.min.y || y > state.bounds.max.y ||
        z < state.bounds.min.z || z > state.bounds.max.z
      ) {
        return;
      }

      if (y >= state.bounds.min.y && y <= state.origin.y - 1) {
        if (!isMaintenance() || !isOperator(event.player)) {
          event.cancel = true;
          return;
        }
      }

      const stall = stallAt(event.block);
      const term = isTerminal(event.block);
      const inv = event.block.getComponent('minecraft:inventory') as BlockInventoryComponent | undefined;
      if (stall || term || inv) {
        if (!isMaintenance() || !isOperator(event.player)) {
          event.cancel = true;
          return;
        }
      }
    });

    world.beforeEvents.playerInteractWithEntity.subscribe(event => {
      let state: BankState | undefined;
      try {
        state = getState();
      } catch {
        event.cancel = true;
        return;
      }
      if (!state || event.target.dimension.id !== state.dimension) return;
      if (
        event.target.typeId === 'economy:display' ||
        event.target.hasTag('economy:display') ||
        isTeller(event.target)
      ) {
        event.cancel = true;
      }
    });

    world.beforeEvents.entityHurt.subscribe(event => {
      let state: BankState | undefined;
      try {
        state = getState();
      } catch {
        return;
      }
      if (!state || event.hurtEntity.dimension.id !== state.dimension) return;
      if (
        event.hurtEntity.hasTag('economy:bank') ||
        event.hurtEntity.typeId === 'economy:display' ||
        isTeller(event.hurtEntity)
      ) {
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
