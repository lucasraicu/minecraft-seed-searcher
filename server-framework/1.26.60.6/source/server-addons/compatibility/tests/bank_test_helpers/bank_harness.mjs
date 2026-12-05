import { hudClientPrelude } from '../helpers/hud_client_inline.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import {installGraveRecovery} from '../grave_recovery_vm.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const VENDOR_DIR = path.resolve(__dirname, '../../vendor');
const GRAVE_SCRIPT_PATH = path.join(VENDOR_DIR, 'grave/scripts/grave.js');
const LANDCLAIM_DB_PATH = path.join(VENDOR_DIR, 'landclaim/scripts/database.js');
const LANDCLAIM_BRIDGE_PATH = path.join(VENDOR_DIR, 'landclaim/scripts/bank-bridge.js');
const LANDCLAIM_ARENA_COMBAT_PATH = path.join(VENDOR_DIR, 'landclaim/scripts/civic-arena-combat.js');

export class MockEventSignal {
  constructor() {
    this.subscribers = [];
  }
  subscribe(fn) {
    this.subscribers.push(fn);
    return fn;
  }
  fire(event) {
    for (const fn of this.subscribers) {
      fn(event);
    }
  }
}

export class MockBlockPermutation {
  constructor(states = {}) {
    this.states = { ...states };
  }
  getState(name) {
    return this.states[name];
  }
  withState(name, value) {
    return new MockBlockPermutation({ ...this.states, [name]: value });
  }
}

export class MockContainer {
  constructor(size = 36) {
    this.size = size;
    this.slots = new Map();
  }
  getItem(slot) {
    return this.slots.get(slot);
  }
  setItem(slot, item) {
    if (item === undefined || item === null) {
      this.slots.delete(slot);
    } else {
      this.slots.set(slot, item);
    }
  }
  addItem(item) {
    for (let i = 0; i < this.size; i++) {
      if (!this.slots.has(i)) {
        this.slots.set(i, item);
        return undefined;
      }
    }
    return item;
  }
  moveItem(fromSlot, toSlot, targetContainer) {
    const item = this.getItem(fromSlot);
    if (item) {
      targetContainer.setItem(toSlot, item);
      this.setItem(fromSlot, undefined);
    }
  }
  transferItem(fromSlot,targetContainer) {
    const item=this.getItem(fromSlot);if(!item)return;
    const leftover=targetContainer.addItem(item);
    this.setItem(fromSlot,leftover);return leftover;
  }
}

export class MockEquippable {
  constructor() {
    this.slots = new Map();
  }
  getEquipmentSlot(slot) {
    return {
      getItem: () => this.slots.get(slot),
    };
  }
  setEquipment(slot, item = undefined) {
    if (item === undefined || item === null) {
      this.slots.delete(slot);
    } else {
      this.slots.set(slot, item);
    }
  }
}

export class MockBlock {
  constructor({ typeId = 'minecraft:air', location = { x: 0, y: 0, z: 0 }, dimension = null, states = {} } = {}) {
    this.typeId = typeId;
    this.location = { ...location };
    this.dimension = dimension;
    this.permutation = new MockBlockPermutation(states);
    this.container = null;
    if (typeId === 'minecraft:chest' || typeId === 'minecraft:barrel') {
      this.container = new MockContainer(54);
    }
  }
  setPermutation(perm) {
    this.permutation = perm;
  }
  get isAir() {
    return this.typeId === 'minecraft:air';
  }
  get isLiquid() {
    return (
      this.typeId === 'minecraft:water' ||
      this.typeId === 'minecraft:flowing_water' ||
      this.typeId === 'minecraft:lava' ||
      this.typeId === 'minecraft:flowing_lava'
    );
  }
  get isSolid() {
    if (this.isAir || this.isLiquid) return false;
    const nonSolids = [
      'minecraft:tallgrass',
      'minecraft:short_grass',
      'minecraft:yellow_flower',
      'minecraft:red_flower',
    ];
    return !nonSolids.includes(this.typeId);
  }
  getComponent(name) {
    if (name === 'inventory' && this.container) {
      return { container: this.container };
    }
    return null;
  }
}

export class MockEntity {
  constructor({ typeId, location = { x: 0, y: 0, z: 0 }, dimension = null, id = 'ent-1', name = 'Entity' } = {}) {
    this.typeId = typeId;
    this.id = id;
    this.name = name;
    this.nameTag = '';
    this.location = { ...location };
    this.dimension = dimension;
    this.tags = new Set();
    this.dynamicProperties = new Map();
    this.properties = new Map();
    this.commands = [];
    this.triggeredEvents = [];
    this.teleportCalls = [];
    this.inventory = new MockContainer(typeId === 'minecraft:player' ? 36 : 42);
    this.equippable = new MockEquippable();
    this.onScreenDisplay = {
      actionBar: '',
      setActionBar: (text) => {
        this.onScreenDisplay.actionBar = text;
      },
    };
    this.messages = [];
    this.selectedSlotIndex = 0;
    this.levels = 0;
  }
  addTag(tag) {
    this.tags.add(tag);
  }
  hasTag(tag) {
    return this.tags.has(tag);
  }
  removeTag(tag) {
    this.tags.delete(tag);
  }
  getTags() {
    return Array.from(this.tags);
  }
  setDynamicProperty(key, val) {
    if (val === undefined) {
      this.dynamicProperties.delete(key);
    } else {
      this.dynamicProperties.set(key, val);
    }
  }
  getDynamicProperty(key) {
    return this.dynamicProperties.get(key);
  }
  setProperty(key, val) {
    this.properties.set(key, val);
  }
  getProperty(key) {
    return this.properties.get(key);
  }
  runCommand(cmd) {
    this.commands.push(cmd);
    if (this.dimension) {
      this.dimension.runCommand(cmd);
    }
  }
  triggerEvent(eventName) {
    this.triggeredEvents.push(eventName);
  }
  remove() {
    this.removed=true;
    if(this.dimension)this.dimension.entities=this.dimension.entities.filter(entity=>entity!==this);
  }
  teleport(loc, opts) {
    this.location = { ...loc };
    this.teleportCalls.push({ loc, opts });
  }
  sendMessage(msg) {
    this.messages.push(msg);
  }
  getComponent(name) {
    if (name === 'inventory') return { container: this.inventory };
    if (name === 'equippable') return this.equippable;
    return null;
  }
  addLevels(amt) {
    this.levels = (this.levels || 0) + amt;
    return this.levels;
  }
}

export class MockDimension {
  constructor(id = 'minecraft:overworld') {
    this.id = id;
    this.blocks = new Map();
    this.entities = [];
    this.commands = [];
    this.particles = [];
    this.spawnedItems = [];
    this.unloadedChunks = new Set();
  }
  _key(loc) {
    return `${Math.floor(loc.x)},${Math.floor(loc.y)},${Math.floor(loc.z)}`;
  }
  getBlock(loc) {
    const k = this._key(loc);
    if (this.unloadedChunks.has(k)) {
      return undefined;
    }
    if (!this.blocks.has(k)) {
      this.blocks.set(
        k,
        new MockBlock({
          typeId: 'minecraft:air',
          location: { x: Math.floor(loc.x), y: Math.floor(loc.y), z: Math.floor(loc.z) },
          dimension: this,
        })
      );
    }
    return this.blocks.get(k);
  }
  setBlockType(loc, typeId) {
    const k = this._key(loc);
    if (this.unloadedChunks.has(k)) {
      throw new Error(`Cannot setBlockType in unloaded location ${k}`);
    }
    const block = this.getBlock(loc);
    block.typeId = typeId;
    // Dimension.setBlockType returns void in the real API.
  }
  getEntitiesAtBlockLocation(loc) {
    const targetKey = this._key(loc);
    return this.entities.filter((ent) => this._key(ent.location) === targetKey);
  }
  getEntities(query = {}) {
    if (query.type) {
      return this.entities.filter((ent) => ent.typeId === query.type);
    }
    return [...this.entities];
  }
  spawnEntity(typeId, loc) {
    const ent = new MockEntity({
      typeId,
      location: loc,
      dimension: this,
      id: `ent-${Date.now()}-${Math.random()}`,
    });
    this.entities.push(ent);
    return ent;
  }
  spawnItem(itemStack, loc) {
    this.spawnedItems.push({ itemStack, loc });
    return itemStack;
  }
  runCommand(cmd) {
    this.commands.push(cmd);
    // Parse commands like 'setblock ~ ~ ~ air destroy'
    const parts = cmd.trim().split(/\s+/);
    if (parts[0] === 'setblock' && parts[4] === 'destroy') {
      // simulate destroying block at target
    }
  }
  spawnParticle(name, loc, molangMap) {
    this.particles.push({ name, loc, molangMap });
  }
}

export class MockWorld {
  constructor() {
    this.dimensions = new Map([
      ['minecraft:overworld', new MockDimension('minecraft:overworld')],
      ['minecraft:the_nether', new MockDimension('minecraft:the_nether')],
      ['minecraft:the_end', new MockDimension('minecraft:the_end')],
    ]);
    this.dynamicProperties = new Map();
    this.players = [];
    this.sounds = [];
    this.gameRules = {};
    this.beforeEvents = {
      playerBreakBlock: new MockEventSignal(),
      worldInitialize: new MockEventSignal(),
    };
    this.afterEvents = {
      playerSpawn: new MockEventSignal(),
      itemStartUseOn: new MockEventSignal(),
      entityHitBlock: new MockEventSignal(),
      entityDie: new MockEventSignal(),
      worldInitialize: new MockEventSignal(),
    };
    this.dynamicPropertyWriteLimit = 32767;
    this.failNextDynamicPropertySet = false;
  }
  getDimension(id) {
    const normId = id === 'overworld' ? 'minecraft:overworld' : id;
    if (!this.dimensions.has(normId)) {
      this.dimensions.set(normId, new MockDimension(normId));
    }
    return this.dimensions.get(normId);
  }
  getDynamicProperty(key) {
    return this.dynamicProperties.get(key);
  }
  setDynamicProperty(key, val) {
    if (this.failNextDynamicPropertySet) {
      throw new Error(`Dynamic property write failure for ${key}`);
    }
    if (val === undefined) {
      this.dynamicProperties.delete(key);
      return;
    }
    if (typeof val === 'string') {
      const byteLen = Buffer.byteLength(val, 'utf8');
      if (byteLen > this.dynamicPropertyWriteLimit) {
        throw new Error(`Dynamic property '${key}' size ${byteLen} exceeds maximum allowed limit of ${this.dynamicPropertyWriteLimit} bytes`);
      }
    }
    this.dynamicProperties.set(key, val);
  }
  getDynamicPropertyIds() {
    return Array.from(this.dynamicProperties.keys());
  }
  getAllPlayers() {
    return this.players;
  }
  playSound(id, loc, opts) {
    this.sounds.push({ id, loc, opts });
  }
}

export class MockSystem {
  constructor() {
    this.runQueue = [];
    this.intervals = [];
    this.sentScriptEvents = [];
    this.afterEvents = {
      scriptEventReceive: new MockEventSignal(),
    };
  }
  run(fn) {
    this.runQueue.push(fn);
  }
  flush() {
    const pending = [...this.runQueue];
    this.runQueue = [];
    for (const fn of pending) {
      fn();
    }
    return pending.length;
  }
  runInterval(fn, ticks) {
    this.intervals.push({ fn, ticks });
  }
  sendScriptEvent(id, message) {
    this.sentScriptEvents.push({ id, message });
    this.afterEvents.scriptEventReceive.fire({
      id,
      message,
      sourceType: 'Server',
      sourceEntity: null,
      sourceBlock: null,
    });
  }
}

export class MockItemStack {
  constructor(typeId, amount = 1) {
    this.typeId = typeId;
    this.amount = amount;
    this._lore = [];
    this.lockMode = 'none';
    this.keepOnDeath = false;
  }
  setLore(lore) {
    this._lore = [...lore];
  }
  getLore() {
    return [...this._lore];
  }
  clone() {
    const item = new MockItemStack(this.typeId, this.amount);
    item._lore = [...this._lore];
    item.lockMode = this.lockMode;
    item.keepOnDeath = this.keepOnDeath;
    return item;
  }
}

export const EquipmentSlot = {
  Head: 'Head',
  Chest: 'Chest',
  Legs: 'Legs',
  Feet: 'Feet',
  Offhand: 'Offhand',
};

export const ItemLockMode = {
  inventory: 'inventory',
  none: 'none',
  slot: 'slot',
};

export class MolangVariableMap {}

/**
 * Creates a landclaim environment running database.js + bank-bridge.js.
 */
export function createLandClaimBankModule({ world, system, customConfig = {} } = {}) {
  const mockWorld = world || new MockWorld();
  const mockSystem = system || new MockSystem();

  const config = {
    DATA_KEY: 'landclaim_data',
    DEFAULT_CLAIM_LIMIT: 3,
    DEFAULT_MAX_CLAIM_SIZE_X: 64,
    DEFAULT_MAX_CLAIM_SIZE_Z: 64,
    CLAIM_DEPTH: 40,
    DEFAULT_CLAIM_TOOL: 'minecraft:stick',
    ...customConfig,
  };

  let dbCode = fs.readFileSync(LANDCLAIM_DB_PATH, 'utf8');
  dbCode = dbCode
    .replace(/import\s*\{[^}]*\}\s*from\s*["'][^"']+["'];?/g, '')
    .replace(/export\s+let\s+/g, 'let ')
    .replace(/export\s+function\s+/g, 'function ');

  let bridgeCode = fs.readFileSync(LANDCLAIM_BRIDGE_PATH, 'utf8');
  bridgeCode = bridgeCode
    .replace(/import\s*\{[^}]*\}\s*from\s*["'][^"']+["'];?/g, '')
    .replace(/export\s+function\s+/g, 'function ');

  const arenaCombatCode = fs.readFileSync(LANDCLAIM_ARENA_COMBAT_PATH, 'utf8')
    .replace(/^export\s+(?=const\s|function\s)/gm, '');

  const context = vm.createContext({
    world: mockWorld,
    system: mockSystem,
    PlayerPermissionLevel: Object.freeze({Visitor:0,Member:1,Operator:2}),
    ...config,
    console,
    Math,
    JSON,
    Array,
    Buffer,
    Date,
    Number,
    String,
    Boolean,
    Error,
  });

  const combinedScript = new vm.Script(
    `
    (function() {
      ${dbCode}
      const { CIVIC_ARENA_COMBAT_EVENT, handleCivicArenaCombatEvent } = (() => {
        ${arenaCombatCode}
        return { CIVIC_ARENA_COMBAT_EVENT, handleCivicArenaCombatEvent };
      })();
      ${bridgeCode}
      installBankBridge();
      return {
        get ALL_DATA() { return ALL_DATA; },
        set ALL_DATA(v) { ALL_DATA = v; },
        loadAllData,
        saveAllData,
        getPlayerData,
        getClaimAt,
        isStorageReady,
        isStorageFrozen,
        getStorageError,
        installBankBridge
        ,isAuthorizedBankRenovation,getVerifiedBankZone,isAuthorizedBankFixtureBlock
      };
    })()
  `,
    { filename: 'landclaim_bank_module.js' }
  );

  const db = combinedScript.runInContext(context);

  return {
    context,
    world: mockWorld,
    system: mockSystem,
    db,
    ALL_DATA: db.ALL_DATA,
    isStorageReady: db.isStorageReady,
    saveAllData: db.saveAllData,
    loadAllData: db.loadAllData,
  };
}

/**
 * Creates a grave environment running grave.js.
 */
export function createGraveBankModule({ world, system } = {}) {
  const mockWorld = world || new MockWorld();
  const mockSystem = system || new MockSystem();

  const sandbox = {
    world: mockWorld,
    system: mockSystem,
    EquipmentSlot,
    ItemStack: MockItemStack,
    ItemLockMode,
    MolangVariableMap,
    Math,
    parseInt,
    console,
  };

  const context = vm.createContext(sandbox);
  const rawSource = fs.readFileSync(GRAVE_SCRIPT_PATH, 'utf8');
  const strippedSource = rawSource.replace(/^\s*import\s+.*?;?\s*$/gm, '// [stripped import]');

  installGraveRecovery(context);
  vm.runInContext(hudClientPrelude() + strippedSource, context);

  return {
    context,
    world: mockWorld,
    system: mockSystem,
    syncGraveOwnerLabel: context.syncGraveOwnerLabel,
    breakGrave: context.breakGrave,
    graveInventories: context.graveInventories,
    centerCoords: context.centerCoords,
    readBankZone: context.readBankZone,
    insideBank: context.insideBank,
    safeBankGraveLocation: context.safeBankGraveLocation,
    playerBreakBlockSignal: mockWorld.beforeEvents.playerBreakBlock,
    scriptEventReceiveSignal: mockSystem.afterEvents.scriptEventReceive,
    itemStartUseOnSignal: mockWorld.afterEvents.itemStartUseOn,
    entityHitBlockSignal: mockWorld.afterEvents.entityHitBlock,
    entityDieSignal: mockWorld.afterEvents.entityDie,
  };
}

