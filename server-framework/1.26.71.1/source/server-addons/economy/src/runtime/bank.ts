import {gameplayPlayers} from './map_surveyor_identity.js';
import {BANK_SETUP_TEMPLATE_SHA256} from './bank_setup_layout.js';
import {civicFixture} from './civic_zones.js';
import {showScreenNotice} from './hud_notice.js';
import {updateBankPresentation} from './bank_presentation.js';
import {BANK_REGISTRATION_PROPERTY,bankRegistrationRevision,writeBankRegistration} from './bank_registration.js';
import {removeBankSigns} from './structure_signs.js';
import {organizedBankSetupReady} from './bank_setup.js';
import {boundStorefrontAt,storefrontBindings,storefrontSlots} from './storefronts.js';
import {readColumnSetup} from './player_columns.js';
import {WorldStoragePort} from './storage.js';
import {SHELF_WORKSPACE} from './shelf_workspace.js';
import {allowsBankFixturePlacement} from './bank_renovation.js';
import {installBankProtectionBridge,requestBankProtection,bankProtectionReady} from './bank_protection_bridge.js';
import {
  classifyBankZone,
  isInsideBank,
  isMovementItem,
  isDestructiveItem,
  isExtractionHazard,
  isAuthorizedWallboard,
  isAuthorizedLotteryTerminal
} from './bank_access_policy.js';
import { resolveTellerWindowBlock, type TellerWindowMatch } from './teller_interaction.js';
import {
  world,
  system,
  Player,
  Block,
  BlockVolume,
  Entity,
  Dimension,
  Container,
  BlockPermutation,
  PlayerPermissionLevel,
  ScriptEventSource,
  BlockInventoryComponent,
  BlockSignComponent
} from '@minecraft/server';
import {beginStorageConstruction,finishStorageConstruction,preflightStorageConstruction,storageReady,readStorageRegistry,pairContainer,type StoragePairSpec} from './bank_storage.js';
import { EconomyEngine } from '../core/engine.js';

export interface BankState {
  structureHash?: string;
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

export interface BankOverlayBlock {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly typeId: string;
  readonly states?: Record<string, boolean | number | string>;
}

export interface BankLayoutConfig {
  enforceStateBinding?: boolean;
  layoutVersion?: number;
  staffMinY?: number;
  storagePairs?: StoragePairSpec[];
  verified: boolean;
  name: string;
  structureHash?: string;
  registrationAnchors?: readonly BankOverlayBlock[];
  dimensions: { width: number; height: number; length: number };
  centroidOffset: { x: number; y: number; z: number };
  shulkers: Array<{ id: string; x: number; y: number; z: number; blockType?: string; sign?: { x: number; y: number; z: number } }>;
  tellers: Array<{ typeId: string; x: number; y: number; z: number }>;
  displays: Array<{ typeId: string; x: number; y: number; z: number }>;
  terminals: Array<{ typeId: string; x: number; y: number; z: number }>;
  overlay?: readonly BankOverlayBlock[];
}

export interface BankRuntime {
  getState(): BankState | undefined;
  isMaintenance(): boolean;
  setMaintenance(player: Player, enabled: boolean): void;
  canMutate(player: Player): boolean;
  canUseTeller(player: Player): boolean;
  stallAt(block: Block): { id: string; location: { dimension: string; x: number; y: number; z: number } } | undefined;
  isTerminal(block: Block): boolean;
  isTeller(entity: Entity): boolean;
  tellerWindowAt?(block: Block, player: Player, itemStack?: { readonly typeId?: string }): TellerWindowMatch | undefined;
  cardAllowed(player: Player): boolean;
  previewPlacement(player: Player, cx: number, cz: number): PlacementPreview;
  place(player: Player, preview: PlacementPreview): void;
  register(player: Player, cx: number, groundY: number, cz: number): void;
  commission(player: Player, claimConfirmed: boolean): 'preparing' | 'ready' | void;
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

  for (let dx = 0; dx < width; dx++) {
    for (let dz = 0; dz < length; dz++) {
      const x = origin.x + dx, z = origin.z + dz;
      const b = dimension.getTopmostBlock({ x, z });
      if (!b) return { valid: false, reason: `Unloaded survey column (${x}, ${z})` };
      if (b.isLiquid) return { valid: false, reason: `Liquid surface at (${x}, ${z})` };
      if (b.location.y >= origin.y) return { valid: false, reason: `Occupied bank volume at (${x}, ${b.location.y}, ${z})` };
    }
  }

  for (let i = 0; layout.layoutVersion !== 2 && i < 80; i++) {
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
  const pendingPreviews = new Map<string, PlacementPreview & { issuedTo: string }>();
  let lastLeaderboardUpdate = 0;
  let cachedLeaderboardText = '§6§lCentral Bank Status§r\n§7Awaiting core data§r';
  let reconciliationIntervalId: number | undefined;

  function getState(): BankState | undefined {
    const raw = world.getDynamicProperty(BANK_REGISTRATION_PROPERTY) as string | undefined;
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
      ![parsed.origin.x,parsed.origin.y,parsed.origin.z].every(Number.isSafeInteger) ||
      !parsed.bounds ||
      !parsed.bounds.min ||
      !parsed.bounds.max ||
      typeof parsed.bounds.min.x !== 'number' ||
      typeof parsed.bounds.min.y !== 'number' ||
      typeof parsed.bounds.min.z !== 'number' ||
      typeof parsed.bounds.max.x !== 'number' ||
      typeof parsed.bounds.max.y !== 'number' ||
      typeof parsed.bounds.max.z !== 'number' ||
      ![parsed.bounds.min.x,parsed.bounds.min.y,parsed.bounds.min.z,parsed.bounds.max.x,parsed.bounds.max.y,parsed.bounds.max.z].every(Number.isSafeInteger) ||
      parsed.bounds.min.x > parsed.bounds.max.x ||
      parsed.bounds.min.y > parsed.bounds.max.y ||
      parsed.bounds.min.z > parsed.bounds.max.z
    ) {
      throw new Error('Bank state dynamic property corrupted: schema validation failed');
    }
    return parsed as BankState;
  }

  function stateMatchesLayout(state: BankState): boolean {
    const layout=getActiveLayout();
    return !layout.enforceStateBinding || state.structureHash===layout.structureHash;
  }

  function assertRegistrationAvailable(): void {
    const existing=getState();
    const commissioned=world.getDynamicProperty('bedrock_econ:commissioned')===true;
    if(!existing && !commissioned)return;
    // An uncommissioned older empty template may be superseded through the
    // explicit placement/registration flow; never migrate an operational bank.
    const diag=activeEngine?.getDiagnostics();
    if(existing && getActiveLayout().enforceStateBinding && !stateMatchesLayout(existing) && !commissioned &&
       !activeEngine?.getBankCommission() && diag?.totalCoins===0 && diag.activeStalls===0 && diag.activeLots===0 &&
       world.getDynamicProperty('bedrock_econ:bank_storage_registry')===undefined)return;
    throw Error('Registration blocked: existing commissioned bank or state already present; replacement is currently unsupported');
  }

  function isMaintenance(): boolean {
    const state=getState();if(state && !stateMatchesLayout(state))return true;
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
    if (!state || !stateMatchesLayout(state)) return false;

    if (getActiveLayout().layoutVersion === 2 && !bankProtectionReady(state, getActiveLayout())) return false;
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

    if (layout.layoutVersion === 2) {
      if (!isOperator(player) && ploc.z - state.origin.z < 14) return false;
      return ploc.y < state.origin.y + (layout.staffMinY ?? 6) && storageReady(state, layout.storagePairs);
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
    if (!state || !block?.typeId || block.dimension.id !== state.dimension) return undefined;
    if(organizedBankSetupReady(state)){
      const storefront=boundStorefrontAt(state,block);
      return storefront?{id:storefront.binding.stallId,location:{dimension:state.dimension,...storefront.slot.counter}}:undefined;
    }
    const relX = block.location.x - state.origin.x;
    const relY = block.location.y - state.origin.y;
    const relZ = block.location.z - state.origin.z;
    const match = layout.shulkers.find(s => s.x === relX && s.y === relY && s.z === relZ);
    if (!match) return undefined;
    const expectedType = match.blockType ?? (layout.layoutVersion === 2 ? 'economy:market_stall' : undefined);
    if (expectedType) {
      if (block.typeId !== expectedType) return undefined;
    } else if (!block.typeId.includes('shulker_box')) {
      return undefined;
    }
    return {
      id: match.id,
      location: { dimension: state.dimension, x: block.location.x, y: block.location.y, z: block.location.z }
    };
  }

  function isTerminal(block: Block): boolean {
    if(block && civicFixture(block))return true;
    const layout = getActiveLayout();
    const state = getState();
    if (!block?.typeId) return false;
    if (state && block.dimension.id === state.dimension) {
      const relX = block.location.x - state.origin.x;
      const relY = block.location.y - state.origin.y;
      const relZ = block.location.z - state.origin.z;
      if (layout.layoutVersion !== 2) {
        if (layout.terminals.some(t => t.x === relX && t.y === relY && t.z === relZ && t.typeId === block.typeId)) return true;
      }
      if (isAuthorizedWallboard(block, state, layout)) return true;
    }
    if (block.typeId === 'economy:lottery_terminal') {
      return isAuthorizedLotteryTerminal(block as any);
    }
    return false;
  }

  function isTeller(entity: Entity): boolean {
    try {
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
    } catch {
      return false;
    }
  }

  function canUseTeller(player: Player): boolean {
    try {
      if (!player || !player.isValid || !canMutate(player)) return false;
      const state = getState();
      if (!state || player.location.y >= state.origin.y + 6) return false;
      const dim = world.getDimension(state.dimension);
      return dim.getEntities({type: 'economy:teller', tags: ['economy:bank']}).some(entity => {
        if (!isTeller(entity)) return false;
        const a = player.location, b = entity.location;
        return (a.x-b.x)**2 + (a.y-b.y)**2 + (a.z-b.z)**2 <= 64;
      });
    } catch {
      return false;
    }
  }

  function tellerWindowAt(
    block: Block,
    player: Player,
    itemStack?: { readonly typeId?: string }
  ): TellerWindowMatch | undefined {
    return resolveTellerWindowBlock({
      block,
      player,
      itemStack,
      state: getState(),
      layout: getActiveLayout(),
      stateMatchesLayout,
      isMaintenance,
      isTeller,
      canUseTeller,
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
    assertRegistrationAvailable();
    if (!isOperator(player)) throw new Error('Operator permission required');
    if (player.dimension.id !== 'minecraft:overworld') {
      throw new Error('Bank placement only allowed in minecraft:overworld');
    }
    if (!Number.isInteger(cx) || !Number.isInteger(cz)) {
      throw new Error('Centroid coordinates CX and CZ must be finite integers');
    }
    let groundY = -64;
    const surveyLayout = getActiveLayout();
    for (let dx = 0; dx < surveyLayout.dimensions.width; dx++) {
      for (let dz = 0; dz < surveyLayout.dimensions.length; dz++) {
        const x = cx - surveyLayout.centroidOffset.x + dx;
        const z = cz - surveyLayout.centroidOffset.z + dz;
        const surface = player.dimension.getTopmostBlock({ x, z });
        if (!surface || surface.isLiquid) throw new Error(`Unloaded or liquid survey column (${x}, ${z})`);
        groundY = Math.max(groundY, surface.location.y + 1);
      }
    }
    // Uneven terrain is valid: place above the highest surveyed surface.
    // The footprint survey and fresh pre-placement survey still reject intrusion.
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
      summary: `Placement preview origin (${originX}, ${groundY}, ${originZ}) size ${layout.dimensions.width}x${layout.dimensions.height}x${layout.dimensions.length}`,
      token,
      expiresAt: Date.now() + 60000
    };
    pendingPreviews.set(token, { ...preview, issuedTo: player.id });
    return preview;
  }

  function place(player: Player, preview: PlacementPreview): void {
    if (!isOperator(player)) throw new Error('Operator permission required');
    const layout = getActiveLayout();
    const stored = pendingPreviews.get(preview.token);
    if (!stored || stored.issuedTo !== player.id || Date.now() > stored.expiresAt) {
      pendingPreviews.delete(preview.token);
      throw new Error('Placement token invalid or expired');
    }
    pendingPreviews.delete(preview.token);
    preview = stored;

    const freshSurvey = surveyFootprint(player.dimension, preview.origin, layout);
    if (!freshSurvey.valid) {
      throw new Error(`Fresh placement survey failed: ${freshSurvey.reason}`);
    }

    if (!layout.verified) {
      throw new Error('Placement blocked: clean verified bank asset not certified; manual template required');
    }

    const assetId = layout.name;
    const structure = world.structureManager.get(assetId);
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

    assertRegistrationAvailable();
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

    assertRegistrationAvailable();

    const layout = getActiveLayout();
    if (!layout.verified) {
      throw new Error('Registration blocked: unverified bank layout');
    }

    const originX = cx - layout.centroidOffset.x;
    const originZ = cz - layout.centroidOffset.z;
    const origin = { x: originX, y: groundY, z: originZ };

    const survey = layout.layoutVersion === 2
      ? {valid: groundY >= -58 && groundY + layout.dimensions.height + 1 <= 319 && Math.abs(origin.x - 2) < 30000000 && Math.abs(origin.z - 2) < 30000000 && Math.abs(origin.x + layout.dimensions.width + 1) < 30000000 && Math.abs(origin.z + layout.dimensions.length + 1) < 30000000, reason: 'Bank bounds exceed height or world limits'}
      : surveyFootprint(player.dimension, origin, layout);
    if (!survey.valid) {
      throw new Error(`Registration footprint validation failed: ${survey.reason}`);
    }

    if (layout.layoutVersion === 2) {
      if (!layout.registrationAnchors || layout.registrationAnchors.length < 8 || new Set(layout.registrationAnchors.map(p=>`${p.x},${p.y},${p.z}`)).size!==layout.registrationAnchors.length) throw new Error('Registration requires certified structure anchors');
      if (layout.shulkers.length!==20 || new Set(layout.shulkers.map(s=>s.id)).size!==20) throw new Error('Registration requires twenty unique stall identities');
      for (const anchor of layout.registrationAnchors) {
        if (![anchor.x,anchor.y,anchor.z].every(Number.isSafeInteger) || anchor.x<0 || anchor.x>=layout.dimensions.width || anchor.y<0 || anchor.y>=layout.dimensions.height || anchor.z<0 || anchor.z>=layout.dimensions.length) throw new Error('Invalid certified structure anchor');
        const block=player.dimension.getBlock({x:origin.x+anchor.x,y:origin.y+anchor.y,z:origin.z+anchor.z});
        if (!block || block.typeId!==anchor.typeId) throw new Error(`Bank structure anchor missing or changed at ${anchor.x},${anchor.y},${anchor.z}`);
      }
    }

    for (const stall of layout.shulkers) {
      const b = player.dimension.getBlock({
        x: origin.x + stall.x,
        y: origin.y + stall.y,
        z: origin.z + stall.z
      });
      if (!b || (layout.layoutVersion === 2 ? (!b.isAir && b.typeId !== 'economy:market_stall') : !b.typeId.includes('shulker_box'))) {
        throw new Error(`Registration failed: stall '${stall.id}' at (${origin.x + stall.x}, ${origin.y + stall.y}, ${origin.z + stall.z}) must be ${layout.layoutVersion===2?'an empty market stall destination':'a valid shulker box'} (found ${b?.typeId ?? 'unloaded'})`);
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
      structureHash: layout.structureHash,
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
    if (layout.layoutVersion === 2) preflightStorageConstruction(state,layout.storagePairs??[]);
    writeBankRegistration(JSON.stringify(state));
    if (layout.layoutVersion === 2) requestBankProtection(state, false, layout);
    refreshDisplays();
    world.setDynamicProperty('bedrock_econ:maintenance_mode', true);
  }

  function commission(player: Player, claimConfirmed: boolean): 'preparing' | 'ready' {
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
    if (!stateMatchesLayout(state)) throw Error('This bank uses an older template. Place and register the remodeled bank before commissioning; the old building is not automatically changed.');

    const dim = world.getDimension(state.dimension);

    if (!activeEngine) throw new Error('Commission blocked: economy engine unavailable');
    if(layout.structureHash===BANK_SETUP_TEMPLATE_SHA256&&!organizedBankSetupReady(state))throw Error('Use Finish Bank Setup to verify all 40 numbered bays before commissioning this bank. Existing storage is not replaced by the legacy builder.');
    // Legacy-only migration path keeps old geometry distinct.
    for (let i = 0; layout.layoutVersion !== 2 && i < 80; i++) {
      const pos = { x: state.origin.x + 1 + (i % 16) * 2, y: state.origin.y - 3, z: state.origin.z + 1 + Math.floor(i / 16) * 2 };
      const block = dim.getBlock(pos);
      if (!block || block.isLiquid) throw new Error(`Vault preflight unavailable at ${JSON.stringify(pos)}`);
      if (block.typeId === 'minecraft:barrel') {
        const container = (block.getComponent('minecraft:inventory') as BlockInventoryComponent | undefined)?.container;
        if (!container || container.size !== 27 || container.emptySlotsCount !== 27) throw new Error('Vault preflight requires empty intact barrels');
      } else if (!block.isAir) throw new Error('Vault preflight requires prepared air space; no automatic excavation');
    }
    let applyRetailOverlay = () => {};
    // Resolve and validate the entire retail overlay before any storage effects.
    if (layout.overlay && layout.overlay.length > 0 && !organizedBankSetupReady(state)) {
      const ownershipKey = `bedrock_econ:retail_owner_${state.origin.x}_${state.origin.y}_${state.origin.z}`;
      const ownershipFingerprint = `${state.dimension}:${layout.structureHash}:${JSON.stringify(layout.overlay)}`;
      const isOwned = world.getDynamicProperty(ownershipKey) === ownershipFingerprint;

      // Resolve every block permutation and verify backing before effects.
      const permutations = layout.overlay.map(entry => BlockPermutation.resolve(entry.typeId, entry.states));
      for (const entry of layout.overlay) {
        if (entry.typeId !== 'minecraft:wall_sign') continue;
        const facing = entry.states?.facing_direction;
        const direction = facing === 2 ? { x: 0, z: 1 } : facing === 3 ? { x: 0, z: -1 } : facing === 4 ? { x: 1, z: 0 } : facing === 5 ? { x: -1, z: 0 } : undefined;
        if (!direction) throw new Error('Retail sign facing is invalid');
        const support = dim.getBlock({ x: state.origin.x + entry.x + direction.x, y: state.origin.y + entry.y, z: state.origin.z + entry.z + direction.z });
        if (!support?.isSolid) throw new Error('Retail sign backing is missing or altered');
      }
      // Phase 1: Fail-closed preflight check across all destination blocks
      for (const entry of layout.overlay) {
        const wx = state.origin.x + entry.x;
        const wy = state.origin.y + entry.y;
        const wz = state.origin.z + entry.z;
        const block = dim.getBlock({ x: wx, y: wy, z: wz });
        if (!block) throw new Error(`Retail overlay block at (${wx}, ${wy}, ${wz}) unloaded`);

        if (isOwned) {
          if (block.typeId !== entry.typeId) {
            throw new Error(`Owned retail stall altered: expected ${entry.typeId} at (${wx}, ${wy}, ${wz}) but found ${block.typeId}`);
          }
          if (entry.typeId.includes('shulker_box')) {
            const inv = block.getComponent('minecraft:inventory') as BlockInventoryComponent | undefined;
            if (!inv?.container || inv.container.size !== 27) {
              throw new Error(`Owned retail container at (${wx}, ${wy}, ${wz}) corrupted`);
            }
            if (inv.container.emptySlotsCount !== 27) {
              throw new Error(`Owned retail container at (${wx}, ${wy}, ${wz}) not empty; manual evacuation required`);
            }
          }
        } else {
          if (!block.isAir) {
            throw new Error(`Retail overlay position obstructed by non-air block ${block.typeId} at (${wx}, ${wy}, ${wz}). Refusing automatic adoption/excavation`);
          }
        }
      }

      applyRetailOverlay = () => {
      if (!isOwned) {
        for (const [index, entry] of (layout.overlay ?? []).entries()) {
          const wx = state.origin.x + entry.x;
          const wy = state.origin.y + entry.y;
          const wz = state.origin.z + entry.z;
          const block = dim.getBlock({ x: wx, y: wy, z: wz })!;
          block.setPermutation(permutations[index]);

          if (entry.typeId.includes('shulker_box')) {
            const inv = block.getComponent('minecraft:inventory') as BlockInventoryComponent | undefined;
            if (!inv?.container || inv.container.size !== 27) {
              throw new Error(`Placed retail shulker at (${wx}, ${wy}, ${wz}) missing valid 27-slot container`);
            }
          }
        }
        world.setDynamicProperty(ownershipKey, ownershipFingerprint);
      }
      };
    }
    if (layout.layoutVersion === 2) preflightStorageConstruction(state,layout.storagePairs??[]);
    if (layout.layoutVersion === 2) {
      const min={x:state.bounds.min.x-12,y:Math.max(-64,state.bounds.min.y-12),z:state.bounds.min.z-12};
      const max={x:state.bounds.max.x+12,y:Math.min(319,state.bounds.max.y+12),z:state.bounds.max.z+12};
      // Bound each native volume query and require loaded chunks throughout the envelope.
      const types=['minecraft:hopper','minecraft:piston','minecraft:sticky_piston','minecraft:rail','minecraft:golden_rail','minecraft:detector_rail','minecraft:activator_rail'];
      for(let x=min.x;x<=max.x;x+=16)for(let y=min.y;y<=max.y;y+=16)for(let z=min.z;z<=max.z;z+=16) {
        const hazards=dim.getBlocks(new BlockVolume({x,y,z},{x:Math.min(x+15,max.x),y:Math.min(y+15,max.y),z:Math.min(z+15,max.z)}),{includeTypes:types},false);
        if(hazards.getCapacity()>0)throw new Error('Remove extraction rails, hoppers and pistons within 12 blocks of the bank before commissioning.');
      }
      const carts=dim.getEntities({type:'minecraft:hopper_minecart'}).some(entity=>entity.typeId==='minecraft:hopper_minecart' && entity.location.x>=min.x && entity.location.x<=max.x && entity.location.y>=min.y && entity.location.y<=max.y && entity.location.z>=min.z && entity.location.z<=max.z);
      if(carts)throw new Error('Remove extraction hopper minecarts within 12 blocks of the bank before commissioning.');
    }
    if (layout.layoutVersion === 2 && !bankProtectionReady(state, layout)) {
      requestBankProtection(state,true,layout);
      system.runTimeout(()=>{
        try {
          if(!bankProtectionReady(state, layout))throw new Error('Land Claim and Grave protection must both acknowledge this bank. Check overlapping claims and addon logs.');
          const status=commission(player,claimConfirmed);
          if(status==='ready' && player.isValid)player.sendMessage('§a[Central Bank] Protection verified; the bank is open.');
        }catch(error){if(player.isValid)player.sendMessage(`§cBank remains closed: ${String(error)}`);}
      },20);
      return 'preparing';
    }

    if (layout.layoutVersion === 2) applyRetailOverlay();
    if (layout.layoutVersion === 2 && !storageReady(state,layout.storagePairs)) {
      throw new Error('Place and link all twenty upstairs storage columns with the storage setup tool before commissioning. Each needs three market double chests and one Special Requests double chest.');
    }

    if (layout.layoutVersion !== 2) applyRetailOverlay();

    for (let i = 0; layout.layoutVersion !== 2 && i < 80; i++) {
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
    return 'ready';
  }

  /** Maintenance editing never bypasses saved customer/display custody. A
   * birch shelf has no script inventory component, so component absence cannot
   * prove it is empty. Relink after returning samples before removing fixtures. */
  function protectedManualEditCell(state:BankState,point:{x:number;y:number;z:number}):boolean {
    if(getActiveLayout().layoutVersion!==2)return false;
    const same=(p:{x:number;y:number;z:number})=>p.x===point.x&&p.y===point.y&&p.z===point.z;
    if(readColumnSetup(state).columns.some(column=>column.units.some(unit=>[unit.a,unit.b].some(same))))return true;
    if(state.structureHash===BANK_SETUP_TEMPLATE_SHA256){
      const slots=storefrontSlots(state);
      if(storefrontBindings(state).some(binding=>{const slot=slots.find(slot=>slot.slotId===binding.slotId)!;return [slot.counter,slot.shelf].some(same);}))return true;
      const registry=readStorageRegistry(state,getActiveLayout().storagePairs);
      if(registry&&new WorldStoragePort().loadShard(`shelf_workspace_${registry.bankId}`)!==null){
        const absolute=(p:{x:number;y:number;z:number})=>({x:p.x+state.origin.x,y:p.y+state.origin.y,z:p.z+state.origin.z});
        if([SHELF_WORKSPACE.shelf,SHELF_WORKSPACE.input,{...SHELF_WORKSPACE.shelf,y:SHELF_WORKSPACE.shelf.y-1}].map(absolute).some(same))return true;
      }
    }
    return false;
  }

  function getEscrowContainer(barrelIndex: number): Container | undefined {
    if (getActiveLayout().layoutVersion === 2) {
      const state=getState();if(!state)return undefined;
      const reg = readStorageRegistry(state,getActiveLayout().storagePairs);
      const unit = reg?.units[barrelIndex];
      return reg && unit ? pairContainer(reg,unit) : undefined;
    }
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
    if (!state || !stateMatchesLayout(state)) return;

    let dim: Dimension;
    try {
      dim = world.getDimension(state.dimension);
    } catch {
      return;
    }
    if (!dim) return;

    updateLeaderboardCache();

    const layout = getActiveLayout();
    for (const spec of layout.shulkers) {
      if (!spec.sign) continue;
      const block = dim.getBlock({ x: state.origin.x + spec.sign.x, y: state.origin.y + spec.sign.y, z: state.origin.z + spec.sign.z });
      if (!block) continue;
      const sign = block.getComponent('minecraft:sign') as BlockSignComponent | undefined;
      if (!sign) continue;
      // These authored signs are decoration, not additional market directories.
      sign.setText('');
      sign.setWaxed(true);
    }
    // Remove leftover template signs (STRUCTURES.md); guarded, only exact known signs.
    if (state.structureHash === layout.structureHash) {
      try { removeBankSigns(dim, state.origin); } catch { /* Retried on the next refresh. */ }
    }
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
        (layout.enforceStateBinding ? e.hasTag(`economy:teller_slot_${i}`) :
          Math.abs(e.location.x - targetLoc.x) <= 2.5 && Math.abs(e.location.z - targetLoc.z) <= 2.5)
      );

      if (matching.length === 0) {
        try {
          const spawned = dim.spawnEntity<string>(tellerSpec.typeId, targetLoc);
          spawned.addTag('economy:bank');
          spawned.addTag('economy:teller');
          spawned.addTag(`economy:teller_slot_${i}`);
          spawned.nameTag = ''; // Viewer-gated TextPrimitive supplies the public label.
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
        if (primary.nameTag !== '') {
          primary.nameTag = '';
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
          const spawned = dim.spawnEntity<string>(dispSpec.typeId, targetLoc);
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
    installBankProtectionBridge();
    system.afterEvents.scriptEventReceive.subscribe(event=>{
      if(!['economy:bank_runtime_audit','economy:bank_service_repair'].includes(event.id)||event.sourceType!==ScriptEventSource.Server||event.sourceEntity||event.sourceBlock)return;
      system.run(()=>{try{
        const state=getState(),layout=getActiveLayout();
        if(event.id==='economy:bank_service_repair'){
          if(!state||!stateMatchesLayout(state)||!activeEngine?.getBankCommission()?.commissioned)throw Error('Repair requires the matching already-commissioned bank');
          requestBankProtection(state,true,layout);
        }
        const dim=state?world.getDimension(state.dimension):undefined;
        console.warn(`[BANK_RUNTIME_AUDIT] ${JSON.stringify({stateHash:state?.structureHash,layoutHash:layout.structureHash,stateMatches:state?stateMatchesLayout(state):false,rawCommissioned:world.getDynamicProperty('bedrock_econ:commissioned'),rawMaintenance:world.getDynamicProperty('bedrock_econ:maintenance_mode'),effectiveMaintenance:isMaintenance(),coreCommission:activeEngine?.getBankCommission(),protectionReady:state?bankProtectionReady(state,layout):false,storageReady:state?storageReady(state,layout.storagePairs):false,storageRegistry:world.getDynamicProperty('bedrock_econ:bank_storage_registry')!==undefined,tellers:dim?.getEntities({type:'economy:teller',tags:['economy:bank']}).map(e=>({location:e.location,authorized:isTeller(e)})),players:gameplayPlayers().map(p=>({operator:isOperator(p),location:p.location,canMutate:canMutate(p),canUseTeller:canUseTeller(p)})),screens:world.primitiveShapesManager.getShapes().map(s=>({location:s.location,visibleTo:s.visibleTo.length,defaultVisibleToAll:s.defaultVisibleToAll,color:s.color}))})}`);
      }catch(error){console.warn(`[BANK_RUNTIME_AUDIT] ${String(error)}`);}});
    });
    system.afterEvents.scriptEventReceive.subscribe(event=>{
      if(event.id!=='economy:bank_presentation_upgrade'||event.sourceType!==ScriptEventSource.Server||event.sourceEntity||event.sourceBlock)return;
      system.run(()=>{try{
        const state=getState(),layout=getActiveLayout();if(!state||!layout.structureHash)throw Error('Bank registration missing');
        const next=updateBankPresentation(state,layout.structureHash,world.getDimension(state.dimension));
        refreshDisplays();requestBankProtection(next,false,layout);
        console.warn(`[BANK_PRESENTATION] ${JSON.stringify({status:'PASS',origin:next.origin,customerChairWorldZ:next.origin.z+17,structureHash:next.structureHash})}`);
      }catch(error){console.warn(`[BANK_PRESENTATION] ${JSON.stringify({status:'REFUSED',error:String(error)})}`);}});
    });
    // Interaction denial is immediate; position enforcement also catches flying,
    // pearls and command/portal arrivals on the next server tick.
    let guardRevision = -1;
    let guardState: BankState | undefined;
    system.runInterval(() => {
      try {
        const players = gameplayPlayers();
        if (!players.length) return;
        const revision = bankRegistrationRevision();
        if (revision !== guardRevision) {
          guardState = getState();
          guardRevision = revision;
        }
        const state = guardState, layout = getActiveLayout();
        if (!state || layout.layoutVersion !== 2) return;
        const landing={x:state.origin.x+16.5,y:state.origin.y+2,z:state.origin.z+15.5};
        for(const player of players) {
          if(isOperator(player) || player.dimension.id!==state.dimension)continue;
          const p=player.location;
          if(p.x<state.bounds.min.x || p.x>state.bounds.max.x+1 || p.z<state.bounds.min.z || p.z>state.bounds.max.z+1)continue;
          const zone = classifyBankZone(p, state, layout.staffMinY);
          if (zone === 'public_concourse' || zone === 'outside') continue;

          const dim=world.getDimension(state.dimension);
          const feet=dim.getBlock(landing),head=dim.getBlock({...landing,y:landing.y+1}),floor=dim.getBlock({...landing,y:landing.y-1});
          if(feet?.isAir && head?.isAir && floor?.isSolid) {
            player.teleport(landing,{dimension:dim});
            if (zone === 'staff_storage') {
              player.sendMessage('§eBank storage is staff-only. Manage stock at your stall downstairs.');
            } else {
              player.sendMessage('§eBank counter and staff areas are restricted. Please remain in the lobby.');
            }
          } else {world.setDynamicProperty('bedrock_econ:maintenance_mode',true);}
        }
      } catch (error) {console.warn(`[Central Bank] Access guard: ${String(error)}`);}
    },1);
    if (reconciliationIntervalId === undefined) {
      reconciliationIntervalId = system.runInterval(() => {
        try {
          reconcileEntitiesAndDisplays();
          const state=getState();if(state && getActiveLayout().layoutVersion===2)requestBankProtection(state, false, getActiveLayout());
        } catch {
          // Limited diagnostic safe handle
        }
      }, 600);
    }

    world.beforeEvents.playerBreakBlock.subscribe(event => {
      if (isOperator(event.player)) return; // Trusted operators may edit blocks directly.
      let state: BankState | undefined;
      try {
        state = getState();
      } catch {
        event.cancel = true;
        return;
      }
      if (!state || event.block.dimension.id !== state.dimension) return;
      const { x, y, z } = event.block.location;
      try{if(protectedManualEditCell(state,{x,y,z})){event.cancel=true;return;}}catch{event.cancel=true;return;}
      let reg;
      try {reg = getActiveLayout().layoutVersion === 2 ? readStorageRegistry(state,getActiveLayout().storagePairs) : undefined;}
      catch (_) {event.cancel=true;return;}
      if (reg?.units.some(u=>[u.a,u.b].some(p=>p.x+state!.origin.x===x && p.y+state!.origin.y===y && p.z+state!.origin.z===z))) {event.cancel=true;system.run(()=>showScreenNotice(event.player,'§cYou cannot destroy blocks in Central Bank.§r'));return;}
      if (
        x >= state.bounds.min.x && x <= state.bounds.max.x &&
        y >= state.bounds.min.y && y <= state.bounds.max.y &&
        z >= state.bounds.min.z && z <= state.bounds.max.z
      ) {
        // Explicit per-player maintenance demolition; registered storage stays protected above.
        if (isOperator(event.player) && event.player.hasTag?.('economy:bank_demolition')===true && isMaintenance()) {
          try {
            const inventory = event.block.getComponent('minecraft:inventory') as BlockInventoryComponent | undefined;
            if (!inventory || (inventory.container && inventory.container.emptySlotsCount === inventory.container.size)) return;
          } catch { /* Unreadable inventories remain protected. */ }
        }
        event.cancel = true;
        system.run(()=>showScreenNotice(event.player,'§cYou cannot destroy blocks in Central Bank.§r'));
      }
    });

    world.beforeEvents.playerPlaceBlock.subscribe(event => {
      if (isOperator(event.player)) return; // No maintenance mode or demolition tag required.
      let state: BankState | undefined;
      try { state = getState(); } catch { event.cancel = true; return; }
      if (!state || event.block.dimension.id !== state.dimension) return;
      const offsets: Record<string, { x: number; y: number; z: number }> = {
        Up: { x: 0, y: 1, z: 0 }, Down: { x: 0, y: -1, z: 0 },
        East: { x: 1, y: 0, z: 0 }, West: { x: -1, y: 0, z: 0 },
        South: { x: 0, y: 0, z: 1 }, North: { x: 0, y: 0, z: -1 },
      };
      const delta = offsets[event.face];
      const origin = event.block.location;
      const target = delta ? { x: origin.x + delta.x, y: origin.y + delta.y, z: origin.z + delta.z } : origin;
      try{if(protectedManualEditCell(state,target)){event.cancel=true;return;}}catch{event.cancel=true;return;}
      if(delta&&isMaintenance()&&allowsBankFixturePlacement(state,event.player,target,event.permutationToPlace.type.id))return;
      const inside = (point: { x: number; y: number; z: number }) =>
        point.x >= state!.bounds.min.x && point.x <= state!.bounds.max.x &&
        point.y >= state!.bounds.min.y && point.y <= state!.bounds.max.y &&
        point.z >= state!.bounds.min.z && point.z <= state!.bounds.max.z;
      if (inside(target) && isOperator(event.player) && event.player.hasTag?.('economy:bank_demolition')===true && isMaintenance() &&
          !isExtractionHazard(event.permutationToPlace.type.id) && !isDestructiveItem(event.permutationToPlace.type.id)) return;
      if (inside(origin) || inside(target)) event.cancel = true;
      if ((inside(origin) || inside(target)) && /hopper|piston|chest|barrel/.test(event.permutationToPlace.type.id)) event.cancel=true;
      if (getActiveLayout().layoutVersion === 2 && /hopper|piston|rail/.test(event.permutationToPlace.type.id) &&
          target.x>=state.bounds.min.x-12 && target.x<=state.bounds.max.x+12 && target.z>=state.bounds.min.z-12 && target.z<=state.bounds.max.z+12 && target.y>=state.bounds.min.y-12 && target.y<=state.bounds.max.y+12) event.cancel=true;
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
      const insideBank = (b: { x: number; y: number; z: number }) =>
        b.x >= min.x && b.x <= max.x && b.y >= min.y && b.y <= max.y && b.z >= min.z && b.z <= max.z;
      const impacted = event.getImpactedBlocks ? event.getImpactedBlocks() : [];
      const hasInside = impacted.some(insideBank);
      if (!hasInside) return;
      if (typeof (event as any).setImpactedBlocks === 'function') {
        const allowed = impacted.filter((b: any) => !insideBank(b));
        (event as any).setImpactedBlocks(allowed);
      } else {
        event.cancel = true;
      }
    });

    const cancelRestrictedItem = (player: Player, itemStack?: any, targetBlock?: Block): boolean => {
      if (!itemStack?.typeId) return false;
      let state: BankState | undefined;
      try { state = getState(); } catch { return true; }
      if (!state || player.dimension.id !== state.dimension) return false;
      const pLoc = player.location;
      const inBank = isInsideBank(pLoc, state, true) || (targetBlock !== undefined && isInsideBank(targetBlock.location, state));
      if (!inBank) return false;
      const typeId = itemStack.typeId;
      if (isMovementItem(typeId)) {
        if (!isOperator(player)) return true;
      }
      if (isDestructiveItem(typeId) || isExtractionHazard(typeId)) return true;
      return false;
    };

    world.beforeEvents.playerInteractWithBlock.subscribe(event => {
      let state: BankState | undefined;
      try {
        state = getState();
      } catch {
        event.cancel = true;
        return;
      }
      try {
        if (!state || event.block.dimension.id !== state.dimension) return;
        const { x, y, z } = event.block.location;
        const inBank = x >= state.bounds.min.x && x <= state.bounds.max.x &&
                       y >= state.bounds.min.y && y <= state.bounds.max.y &&
                       z >= state.bounds.min.z && z <= state.bounds.max.z;
        if(inBank&&event.block.typeId==='minecraft:hopper'){event.cancel=true;return;}

        if (getActiveLayout().layoutVersion===2 && event.itemStack?.typeId==='minecraft:hopper_minecart' &&
            x>=state.bounds.min.x-12 && x<=state.bounds.max.x+12 && y>=state.bounds.min.y-12 && y<=state.bounds.max.y+12 && z>=state.bounds.min.z-12 && z<=state.bounds.max.z+12) {
          event.cancel=true;return;
        }

        // Cancel prohibited items on bank blocks before action via supported playerInteractWithBlock
        if (event.itemStack && cancelRestrictedItem(event.player, event.itemStack, event.block)) {
          event.cancel = true;
          event.player?.sendMessage?.('§cUse of this item is prohibited inside the bank.');
          return;
        }

        if (!inBank) {
          return;
        }

        // Shelf inventories remain menu-managed even for operators. This also
        // blocks raw hotbar swaps on unlinked or copied shelves inside the bank.
        if(event.block.typeId==='minecraft:birch_shelf'){event.cancel=true;return;}
        // Operators may inspect every block/container; destructive item and
        // extraction restrictions above remain unchanged.
        if (isOperator(event.player)) return;
        const layout = getActiveLayout();
        const isOp = isOperator(event.player);
        const maint = isMaintenance();

        if (layout.layoutVersion === 2 && y >= state.origin.y + (layout.staffMinY ?? 6)) {
          // No direct storage access, including OP while trading. Maintenance OP
          // access is reserved for inspected repairs and never bypasses claims.
          if (!maint || !isOp) { event.cancel=true; return; }
        }

        if (y >= state.bounds.min.y && y <= state.origin.y - 1) {
          if (!maint || !isOp) {
            event.cancel = true;
            return;
          }
        }

        if (!isOp) {
          if (layout.layoutVersion === 2 && z - state.origin.z < 14) {
            event.cancel = true;
            return;
          }

          const stall = stallAt(event.block);
          const term = isTerminal(event.block);
          const tellerWindow = tellerWindowAt(event.block, event.player, event.itemStack);
          if (stall || term || tellerWindow) {
            event.cancel = true;
            return;
          }

          // In public concourse (local z >= 14), allow map board cartography table and frame inspection
          if (
            layout.layoutVersion === 2 &&
            z - state.origin.z >= 14 &&
            ['minecraft:cartography_table', 'minecraft:frame', 'minecraft:glow_frame', 'minecraft:lectern'].includes(event.block.typeId)
          ) {
            return;
          }

          // All other block interactions in bank denied for non-OP
          event.cancel = true;
          return;
        }

        const stall = stallAt(event.block);
        const term = isTerminal(event.block);
        const inv = event.block.getComponent('minecraft:inventory') as BlockInventoryComponent | undefined;
        if (stall || term || inv) {
          if (!maint) {
            event.cancel = true;
            return;
          }
        }
      } catch {
        event.cancel = true;
      }
    });

    world.beforeEvents.playerInteractWithEntity.subscribe(event => {
      try{const state=getState();if(state&&['minecraft:hopper_minecart','economy:display_extractor'].includes(event.target.typeId)&&event.target.dimension.id===state.dimension&&isInsideBank(event.target.location,state,true)){event.cancel=true;return;}}catch{event.cancel=true;return;}
      if (isOperator(event.player)) return;
      let state: BankState | undefined;
      try {
        state = getState();
      } catch {
        event.cancel = true;
        return;
      }
      try {
        if (!state || event.target.dimension.id !== state.dimension) return;
        const targetLoc = event.target.location;
        if (!isInsideBank(targetLoc, state, true)) return;

        if (
          event.target.typeId === 'economy:display' ||
          event.target.hasTag('economy:display') ||
          isTeller(event.target)
        ) {
          event.cancel = true;
          return;
        }

        if (
          ['minecraft:frame', 'minecraft:glow_frame', 'minecraft:item_frame'].includes(event.target.typeId) &&
          targetLoc.z - state.origin.z >= 14
        ) {
          return;
        }

        if (!isOperator(event.player)) {
          event.cancel = true;
        }
      } catch {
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
      try {
        if (!state || event.hurtEntity.dimension.id !== state.dimension) return;
        if (
          event.hurtEntity.hasTag('economy:bank') ||
          event.hurtEntity.typeId === 'economy:display' ||
          isTeller(event.hurtEntity)
        ) {
          event.cancel = true;
        }
      } catch {
        try {
          if (state && event.hurtEntity && isInsideBank(event.hurtEntity.location, state, true)) {
            event.cancel = true;
          }
        } catch {}
      }
    });

    const beforeEventsObj = world.beforeEvents as any;
    if (beforeEventsObj.itemUse) {
      beforeEventsObj.itemUse.subscribe((event: any) => {
        try {
          if (cancelRestrictedItem(event.source, event.itemStack)) {
            event.cancel = true;
            event.source?.sendMessage?.('§cUse of this item is prohibited inside the bank.');
          }
        } catch {}
      });
    }

    if (beforeEventsObj.itemUseOn) {
      beforeEventsObj.itemUseOn.subscribe((event: any) => {
        try {
          if (cancelRestrictedItem(event.source, event.itemStack, event.block)) {
            event.cancel = true;
            event.source?.sendMessage?.('§cUse of this item is prohibited inside the bank.');
          }
        } catch {}
      });
    }
  }

  return {
    getState,
    isMaintenance,
    setMaintenance,
    canMutate,
    canUseTeller,
    stallAt,
    isTerminal,
    isTeller,
    tellerWindowAt,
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
