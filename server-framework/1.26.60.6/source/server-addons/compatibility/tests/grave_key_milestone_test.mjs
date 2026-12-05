import { hudClientPrelude } from './helpers/hud_client_inline.mjs';
import {installGraveRecovery} from './grave_recovery_vm.mjs';
import test, { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import vm from 'node:vm';

const GRAVE_SCRIPT_PATH = fileURLToPath(new URL('../vendor/grave/scripts/grave.js', import.meta.url));

class MockContainer {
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
        return;
      }
    }
    return item;
  }
}

class MockEquippable {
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

class MockBlockPermutation {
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

class MockBlock {
  constructor({ typeId = 'minecraft:air', location = { x: 0, y: 0, z: 0 }, dimension = null, states = {} } = {}) {
    this.typeId = typeId;
    this.location = { ...location };
    this.dimension = dimension;
    this.permutation = new MockBlockPermutation(states);
  }
  setPermutation(perm) {
    this.permutation = perm;
  }
  get isAir() {
    return this.typeId === 'minecraft:air';
  }
}

class MockEntity {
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
    this.inventory = new MockContainer(typeId === 'minecraft:player' ? 36 : 42);
    this.equippable = new MockEquippable();
    this.onScreenDisplay = {
      actionBar: '',
      setActionBar: (text) => {
        this.onScreenDisplay.actionBar = text;
      },
    };
    this.selectedSlotIndex = 0;
    this.isValid = true;
  }
  addTag(tag) {
    this.tags.add(tag);
  }
  hasTag(tag) {
    return this.tags.has(tag);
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
  }
  triggerEvent(eventName) {
    this.triggeredEvents.push(eventName);
  }
  getComponent(name) {
    if (name === 'inventory') return { container: this.inventory };
    if (name === 'equippable') return this.equippable;
    return null;
  }
}

class MockDimension {
  constructor(id = 'minecraft:overworld') {
    this.id = id;
    this.blocks = new Map();
    this.entities = [];
    this.commands = [];
    this.particles = [];
  }
  _key(loc) {
    return `${Math.floor(loc.x)},${Math.floor(loc.y)},${Math.floor(loc.z)}`;
  }
  getBlock(loc) {
    const k = this._key(loc);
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
    const block = this.getBlock(loc);
    block.typeId = typeId;
    return block;
  }
  getEntitiesAtBlockLocation(loc) {
    const targetKey = this._key(loc);
    return this.entities.filter((ent) => this._key(ent.location) === targetKey);
  }
  getEntities(query = {}) {
    if (query && query.type) {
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
  runCommand(cmd) {
    this.commands.push(cmd);
  }
  spawnParticle(name, loc, molangMap) {
    this.particles.push({ name, loc, molangMap });
  }
}

class MockEventSignal {
  constructor() {
    this.subscribers = [];
  }
  subscribe(fn) {
    this.subscribers.push(fn);
    return fn;
  }
  async fire(event) {
    await Promise.all(this.subscribers.map(fn => fn(event)));
  }
}

class MockWorld {
  constructor() {
    this.dimensions = new Map([
      ['minecraft:overworld', new MockDimension('minecraft:overworld')],
      ['minecraft:nether', new MockDimension('minecraft:nether')],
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
    if (val === undefined) {
      this.dynamicProperties.delete(key);
      return;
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

class MockSystem {
  constructor() {
    this.runQueue = [];
    this.intervals = [];
    this.afterEvents = {
      scriptEventReceive: new MockEventSignal(),
    };
  }
  run(fn) {
    this.runQueue.push(fn);
  }
  async flush() {
    const pending = [...this.runQueue];
    this.runQueue = [];
    for (const fn of pending) {
      await fn();
    }
    return pending.length;
  }
  runInterval(fn, ticks) {
    this.intervals.push({ fn, ticks });
  }
}

class MockItemStack {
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
}

MockContainer.prototype.transferItem = function(slot, destination) {
  const original=this.getItem(slot);if(!original)return;
  if(!Number.isSafeInteger(original.amount)||original.amount<=0)throw Error('Invalid native stack');
  for(let target=0;target<destination.size;target++)if(!destination.getItem(target)){
    destination.setItem(target, original);this.setItem(slot, undefined);return;
  }
  return original;
};
MockItemStack.prototype.isStackableWith = function(other){return this.typeId===other.typeId;};
MockEntity.prototype.sendMessage = function(message){(this.messages??=[]).push(message);};
MockEntity.prototype.remove = function(){this.removed=true;this.dimension.entities=this.dimension.entities.filter(value=>value!==this);};

const EquipmentSlot = {
  Head: 'Head',
  Chest: 'Chest',
  Legs: 'Legs',
  Feet: 'Feet',
  Offhand: 'Offhand',
};

class MolangVariableMap {}

function createTestHarness() {
  const world = new MockWorld();
  const system = new MockSystem();

  const sandbox = {
    world,
    system,
    EquipmentSlot,
    ItemStack: MockItemStack,
    ItemLockMode: { inventory: 'inventory', none: 'none', slot: 'slot' },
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
    world,
    system,
    context,
    breakGrave: context.breakGrave,
    playerBreakBlockSignal: world.beforeEvents.playerBreakBlock,
    itemStartUseOnSignal: world.afterEvents.itemStartUseOn,
    entityHitBlockSignal: world.afterEvents.entityHitBlock,
    playerSpawnSignal: world.afterEvents.playerSpawn,
    scriptEventReceiveSignal: system.afterEvents.scriptEventReceive,
  };
}

describe('Milestone 16: Grave Key Release Producer Tests', () => {
  it('positive key path: own nonempty grave retrieved with key records pending DP and emits economy:grave_key_released', async () => {
    const { world, breakGrave } = createTestHarness();
    const dim = world.getDimension('minecraft:overworld');
    const blockLoc = { x: 10, y: 64, z: 20 };
    const block = dim.getBlock(blockLoc);
    block.typeId = 'effect99:grave';

    const graveEntity = dim.spawnEntity('entity:grave_inventory', { x: 10.5, y: 64.1, z: 20.5 });
    graveEntity.id = 'grave-ent-101';
    graveEntity.addTag('player-uuid-1');

    // Add real items to native container (nonempty)
    graveEntity.inventory.setItem(0, new MockItemStack('minecraft:diamond', 3));
    graveEntity.inventory.setItem(4, new MockItemStack('minecraft:iron_ingot', 10));

    const player = new MockEntity({
      typeId: 'minecraft:player',
      id: 'player-uuid-1',
      name: 'Steve',
      dimension: dim,
    });
    const key = new MockItemStack('effect99:key');
    player.inventory.setItem(0, key);
    player.selectedSlotIndex = 0;
    world.players = [player];

    player.location={...block.location};

    await breakGrave(player, block, false);

    // 1. Grave block cleared to air & transformation triggered
    assert.equal(block.typeId, 'minecraft:air');
    assert.deepEqual(graveEntity.triggeredEvents, []);
    assert.equal(graveEntity.removed,true);

    // 2. Reusable key retained
    assert.equal(player.inventory.getItem(0), key);

    // 3. Durable pending property recorded on player
    const pendingRaw = player.getDynamicProperty('economy:grave_key_release_pending');
    assert.ok(pendingRaw, 'Player must have economy:grave_key_release_pending recorded');
    const pending = JSON.parse(String(pendingRaw));
    assert.equal(pending.version, 1);
    assert.equal(pending.playerId, 'player-uuid-1');
    assert.equal(pending.player, 'player-uuid-1');
    assert.equal(pending.graveId, 'grave-ent-101');
    assert.deepEqual(pending.graveIds, ['grave-ent-101']);
    assert.equal(pending.dimension, 'minecraft:overworld');
    assert.equal(pending.quantity, 13);
    assert.equal(pending.itemCount, 2);
    assert.equal(typeof pending.time, 'number');
    assert.equal(pending.releasePhase, 'inventory_transfer_verified');
    assert.equal(pending.provenReleasePhase, 'inventory_transfer_verified');

    // 4. scriptevent emitted via dimension.runCommand with JSON encoded payload
    const emitted = dim.commands.find((c) => c.startsWith('scriptevent economy:grave_key_released '));
    assert.ok(emitted, 'Dimension must run scriptevent economy:grave_key_released command');
    const payload = JSON.parse(emitted.slice('scriptevent economy:grave_key_released '.length));
    assert.equal(payload.version, 1);
    assert.equal(payload.playerId, 'player-uuid-1');
    assert.equal(payload.quantity, 13);
    assert.equal(payload.dimension, 'minecraft:overworld');

    // 5. Pending property is NOT cleared on emit (only future trusted BA ACK clears it)
    assert.equal(player.getDynamicProperty('economy:grave_key_release_pending'), pendingRaw);
  });

  it('supports real dimensions (Nether and End) for grave release', async () => {
    const { world, breakGrave } = createTestHarness();

    // 1. Nether
    const nether = world.getDimension('minecraft:the_nether');
    const nBlock = nether.getBlock({ x: 50, y: 70, z: 50 });
    nBlock.typeId = 'effect99:blackstone_grave';
    const nGrave = nether.spawnEntity('entity:grave_inventory', { x: 50.5, y: 70.1, z: 50.5 });
    nGrave.id = 'nether-grave-1';
    nGrave.addTag('player-nether-uuid');
    nGrave.inventory.setItem(0, new MockItemStack('minecraft:netherite_ingot', 2));

    const nPlayer = new MockEntity({
      typeId: 'minecraft:player',
      id: 'player-nether-uuid',
      dimension: nether,
    });
    nPlayer.inventory.setItem(0, new MockItemStack('effect99:key'));
    nPlayer.selectedSlotIndex = 0;

    nPlayer.location={...nBlock.location};

    await breakGrave(nPlayer, nBlock);

    assert.equal(nBlock.typeId, 'minecraft:air');
    const nPending = JSON.parse(String(nPlayer.getDynamicProperty('economy:grave_key_release_pending')));
    assert.equal(nPending.dimension, 'minecraft:the_nether');
    assert.equal(nPending.quantity, 2);
    assert.ok(nether.commands.some((c) => c.startsWith('scriptevent economy:grave_key_released ')));

    // 2. End
    const end = world.getDimension('minecraft:the_end');
    const eBlock = end.getBlock({ x: 100, y: 60, z: 100 });
    eBlock.typeId = 'effect99:golden_netherite_grave';
    const eGrave = end.spawnEntity('entity:grave_inventory', { x: 100.5, y: 60.1, z: 100.5 });
    eGrave.id = 'end-grave-1';
    eGrave.addTag('player-end-uuid');
    eGrave.inventory.setItem(0, new MockItemStack('minecraft:elytra', 1));

    const ePlayer = new MockEntity({
      typeId: 'minecraft:player',
      id: 'player-end-uuid',
      dimension: end,
    });
    ePlayer.inventory.setItem(0, new MockItemStack('effect99:key'));
    ePlayer.selectedSlotIndex = 0;

    ePlayer.location={...eBlock.location};

    await breakGrave(ePlayer, eBlock);

    assert.equal(eBlock.typeId, 'minecraft:air');
    const ePending = JSON.parse(String(ePlayer.getDynamicProperty('economy:grave_key_release_pending')));
    assert.equal(ePending.dimension, 'minecraft:the_end');
    assert.equal(ePending.quantity, 1);
    assert.ok(end.commands.some((c) => c.startsWith('scriptevent economy:grave_key_released ')));
  });

  it('rejects wrong owner: no removal, no DP written, no event emitted', async () => {
    const { world, breakGrave } = createTestHarness();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 30, y: 64, z: 30 });
    block.typeId = 'effect99:grave';

    const grave = dim.spawnEntity('entity:grave_inventory', { x: 30.5, y: 64.1, z: 30.5 });
    grave.addTag('owner-steve');
    grave.inventory.setItem(0, new MockItemStack('minecraft:diamond', 64));

    const stranger = new MockEntity({
      typeId: 'minecraft:player',
      id: 'stranger-alex',
      dimension: dim,
    });
    stranger.inventory.setItem(0, new MockItemStack('effect99:key'));
    stranger.selectedSlotIndex = 0;

    stranger.location={...block.location};

    await breakGrave(stranger, block);

    assert.equal(stranger.onScreenDisplay.actionBar, '§cYou are not the owner of this gravestone.');
    assert.equal(block.typeId, 'effect99:grave', 'Block must not be cleared by stranger');
    assert.equal(grave.triggeredEvents.length, 0);
    assert.equal(stranger.getDynamicProperty('economy:grave_key_release_pending'), undefined);
    assert.equal(dim.commands.filter((c) => c.startsWith('scriptevent economy:grave_key_released')).length, 0);
  });

  it('barehand ownerMining while key not selected: breaks grave (gameplay kept) but does NOT count for milestone', async () => {
    const { world, breakGrave } = createTestHarness();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 40, y: 64, z: 40 });
    block.typeId = 'effect99:grave';

    const grave = dim.spawnEntity('entity:grave_inventory', { x: 40.5, y: 64.1, z: 40.5 });
    grave.addTag('owner-miner');
    grave.inventory.setItem(0, new MockItemStack('minecraft:gold_ingot', 5));

    const owner = new MockEntity({
      typeId: 'minecraft:player',
      id: 'owner-miner',
      dimension: dim,
    });
    owner.selectedSlotIndex = 0; // Empty hand

    owner.location={...block.location};

    await breakGrave(owner, block, true); // ownerMining = true with bare hand

    // Gameplay preserved: grave block removed and contents released
    assert.equal(block.typeId, 'minecraft:air');
    assert.deepEqual(grave.triggeredEvents, []);
  assert.equal(grave.removed,true);

    // MUST NOT count for Milestone 16!
    assert.equal(owner.getDynamicProperty('economy:grave_key_release_pending'), undefined);
    assert.equal(dim.commands.filter((c) => c.startsWith('scriptevent economy:grave_key_released')).length, 0);
  });

  it('tool ownerMining (pickaxe) while key not selected: releases items but does NOT count for milestone', async () => {
    const { world, breakGrave } = createTestHarness();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 45, y: 64, z: 45 });
    block.typeId = 'effect99:stone_grave';

    const grave = dim.spawnEntity('entity:grave_inventory', { x: 45.5, y: 64.1, z: 45.5 });
    grave.addTag('owner-pickaxe');
    grave.inventory.setItem(0, new MockItemStack('minecraft:iron_ingot', 16));

    const owner = new MockEntity({
      typeId: 'minecraft:player',
      id: 'owner-pickaxe',
      dimension: dim,
    });
    owner.inventory.setItem(0, new MockItemStack('minecraft:diamond_pickaxe'));
    owner.selectedSlotIndex = 0;

    owner.location={...block.location};

    await breakGrave(owner, block, true);

    assert.equal(block.typeId, 'minecraft:air');
    assert.deepEqual(grave.triggeredEvents, []);
  assert.equal(grave.removed,true);
    assert.equal(owner.getDynamicProperty('economy:grave_key_release_pending'), undefined);
    assert.equal(dim.commands.filter((c) => c.startsWith('scriptevent economy:grave_key_released')).length, 0);
  });

  it('non-key item in itemStartUseOn is rejected and does not break or count', async () => {
    const { world, breakGrave } = createTestHarness();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 50, y: 64, z: 50 });
    block.typeId = 'effect99:wooden_grave';

    const grave = dim.spawnEntity('entity:grave_inventory', { x: 50.5, y: 64.1, z: 50.5 });
    grave.addTag('owner-stick');
    grave.inventory.setItem(0, new MockItemStack('minecraft:emerald', 4));

    const owner = new MockEntity({
      typeId: 'minecraft:player',
      id: 'owner-stick',
      dimension: dim,
    });
    owner.inventory.setItem(0, new MockItemStack('minecraft:stick'));
    owner.selectedSlotIndex = 0;

    owner.location={...block.location};

    await breakGrave(owner, block, false);

    assert.equal(owner.onScreenDisplay.actionBar, '§7Use a grave key or hit your own gravestone to open recovery.');
    assert.equal(block.typeId, 'effect99:wooden_grave');
    assert.equal(grave.triggeredEvents.length, 0);
    assert.equal(owner.getDynamicProperty('economy:grave_key_release_pending'), undefined);
  });

  it('decorative empty grave without entity: no DP, no milestone event', async () => {
    const { world, breakGrave } = createTestHarness();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 55, y: 64, z: 55 });
    block.typeId = 'effect99:grave';
    block.permutation = new MockBlockPermutation({ 'block:destructible': 0 });
    dim.entities = [];

    const owner = new MockEntity({
      typeId: 'minecraft:player',
      id: 'owner-decor',
      dimension: dim,
    });
    owner.inventory.setItem(0, new MockItemStack('effect99:key'));
    owner.selectedSlotIndex = 0;

    owner.location={...block.location};

    await breakGrave(owner, block, false);

    assert.equal(owner.onScreenDisplay.actionBar, '§7There are no stored items in this decorative gravestone.');
    assert.equal(owner.getDynamicProperty('economy:grave_key_release_pending'), undefined);
    assert.equal(dim.commands.filter((c) => c.startsWith('scriptevent economy:grave_key_released')).length, 0);
  });

  it('empty entity container (0 items): grave cleared for gameplay, but does NOT count for milestone', async () => {
    const { world, breakGrave } = createTestHarness();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 60, y: 64, z: 60 });
    block.typeId = 'effect99:grave';

    const grave = dim.spawnEntity('entity:grave_inventory', { x: 60.5, y: 64.1, z: 60.5 });
    grave.addTag('owner-empty');
    // Container has 0 items!

    const owner = new MockEntity({
      typeId: 'minecraft:player',
      id: 'owner-empty',
      dimension: dim,
    });
    owner.inventory.setItem(0, new MockItemStack('effect99:key'));
    owner.selectedSlotIndex = 0;

    owner.location={...block.location};

    await breakGrave(owner, block, false);

    // Grave removed and spawn_item triggered (empty grave removed cleanly)
    assert.equal(block.typeId, 'minecraft:air');
    assert.deepEqual(grave.triggeredEvents, []);
  assert.equal(grave.removed,true);

    // Nonempty check fails closed: NO pending DP and NO scriptevent command!
    assert.equal(owner.getDynamicProperty('economy:grave_key_release_pending'), undefined);
    assert.equal(dim.commands.filter((c) => c.startsWith('scriptevent economy:grave_key_released')).length, 0);
  });

  it('already retrieving fence blocks duplicate release and repeat events', async () => {
    const { world, breakGrave } = createTestHarness();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 65, y: 64, z: 65 });
    block.typeId = 'effect99:grave';

    const grave = dim.spawnEntity('entity:grave_inventory', { x: 65.5, y: 64.1, z: 65.5 });
    grave.addTag('owner-fence');
    grave.inventory.setItem(0, new MockItemStack('minecraft:diamond', 1));
    grave.setDynamicProperty('economy:retrieving', true); // Already retrieving

    const owner = new MockEntity({
      typeId: 'minecraft:player',
      id: 'owner-fence',
      dimension: dim,
    });
    owner.inventory.setItem(0, new MockItemStack('effect99:key'));
    owner.selectedSlotIndex = 0;

    owner.location={...block.location};

    await breakGrave(owner, block, false);

    assert.equal(block.typeId, 'effect99:grave');
    assert.equal(grave.triggeredEvents.length, 0);
    assert.equal(owner.getDynamicProperty('economy:grave_key_release_pending'), undefined);
  });

  it('native inventory transfer failure fails closed without recording DP or emitting event', async () => {
    const { world, breakGrave } = createTestHarness();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 70, y: 64, z: 70 });
    block.typeId = 'effect99:grave';

    const grave = dim.spawnEntity('entity:grave_inventory', { x: 70.5, y: 64.1, z: 70.5 });
    grave.addTag('owner-fail-trigger');
    grave.inventory.setItem(0, new MockItemStack('minecraft:diamond', 2));
    grave.inventory.transferItem = () => {
      throw new Error('Native transfer failure');
    };

    const owner = new MockEntity({
      typeId: 'minecraft:player',
      id: 'owner-fail-trigger',
      dimension: dim,
    });
    owner.inventory.setItem(0, new MockItemStack('effect99:key'));
    owner.selectedSlotIndex = 0;

    owner.location={...block.location};

    await breakGrave(owner, block, false);

    assert.equal(block.typeId, 'effect99:grave');
    assert.equal(owner.getDynamicProperty('economy:grave_key_release_pending'), undefined);
    assert.equal(dim.commands.filter((c) => c.startsWith('scriptevent economy:grave_key_released')).length, 0);
  });

  it('marker cleanup failure does not erase evidence of an already successful native transfer', async () => {
    const { world, breakGrave } = createTestHarness();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 75, y: 64, z: 75 });
    block.typeId = 'effect99:grave';

    const grave = dim.spawnEntity('entity:grave_inventory', { x: 75.5, y: 64.1, z: 75.5 });
    grave.addTag('owner-fail-marker');
    grave.inventory.setItem(0, new MockItemStack('minecraft:diamond', 2));

    dim.setBlockType = () => {
      throw new Error('Read-only chunk write failure');
    };

    const owner = new MockEntity({
      typeId: 'minecraft:player',
      id: 'owner-fail-marker',
      dimension: dim,
    });
    owner.inventory.setItem(0, new MockItemStack('effect99:key'));
    owner.selectedSlotIndex = 0;

    owner.location={...block.location};

    await breakGrave(owner, block, false);

    assert.ok(owner.getDynamicProperty('economy:grave_key_release_pending'));
    assert.equal(dim.commands.filter((c) => c.startsWith('scriptevent economy:grave_key_released')).length, 1);
  });

  it('DP failure cannot fake grant: does NOT emit scriptevent without verified durable storage', async () => {
    const { world, breakGrave } = createTestHarness();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 80, y: 64, z: 80 });
    block.typeId = 'effect99:grave';

    const grave = dim.spawnEntity('entity:grave_inventory', { x: 80.5, y: 64.1, z: 80.5 });
    grave.addTag('owner-dp-fail');
    grave.inventory.setItem(0, new MockItemStack('minecraft:diamond', 10));

    const owner = new MockEntity({
      typeId: 'minecraft:player',
      id: 'owner-dp-fail',
      dimension: dim,
    });
    owner.inventory.setItem(0, new MockItemStack('effect99:key'));
    owner.selectedSlotIndex = 0;
    owner.setDynamicProperty = () => {
      throw new Error('Player DP quota exceeded');
    };

    owner.location={...block.location};

    await breakGrave(owner, block, false);

    assert.equal(block.typeId, 'minecraft:air');
    // No scriptevent emitted because DP write failed (DPfailure can't fake grant)
    assert.equal(dim.commands.filter((c) => c.startsWith('scriptevent economy:grave_key_released')).length, 0);
    // World orphan fallback evidence recorded
    const orphan = world.getDynamicProperty('economy:grave_orphan:owner-dp-fail');
    assert.ok(orphan, 'Orphan evidence should be recorded on world fallback');
    const parsedOrphan = JSON.parse(String(orphan));
    assert.equal(parsedOrphan.quantity, 10);
  });

  it('event emit failure leaves durable pending record for future BA companion retry', async () => {
    const { world, breakGrave } = createTestHarness();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 85, y: 64, z: 85 });
    block.typeId = 'effect99:grave';

    const grave = dim.spawnEntity('entity:grave_inventory', { x: 85.5, y: 64.1, z: 85.5 });
    grave.addTag('owner-emit-fail');
    grave.inventory.setItem(0, new MockItemStack('minecraft:diamond', 5));

    dim.runCommand = (cmd) => {
      if (cmd.startsWith('scriptevent economy:grave_key_released')) {
        throw new Error('Command system temporarily disabled');
      }
    };

    const owner = new MockEntity({
      typeId: 'minecraft:player',
      id: 'owner-emit-fail',
      dimension: dim,
    });
    owner.inventory.setItem(0, new MockItemStack('effect99:key'));
    owner.selectedSlotIndex = 0;

    owner.location={...block.location};

    await breakGrave(owner, block, false);

    // Pending property remains durably on player
    const pendingRaw = owner.getDynamicProperty('economy:grave_key_release_pending');
    assert.ok(pendingRaw, 'Pending record must remain on player when emit fails');
    const parsed = JSON.parse(String(pendingRaw));
    assert.equal(parsed.quantity, 5);
    assert.equal(parsed.playerId, 'owner-emit-fail');
  });

  it('trusted BA server ACK clears pending DP; untrusted entity ACK is rejected', async () => {
    const { world, scriptEventReceiveSignal } = createTestHarness();
    const owner = new MockEntity({
      typeId: 'minecraft:player',
      id: 'player-ack-uuid',
    });
    world.players = [owner];

    const pendingPayload = {
      version: 1,
      encounterId: 'enc-ack-1',
      playerId: 'player-ack-uuid',
      quantity: 7,
    };
    owner.setDynamicProperty('economy:grave_key_release_pending', JSON.stringify(pendingPayload));

    // 1. Untrusted entity source ACK rejected
    await scriptEventReceiveSignal.fire({
      id: 'economy:grave_key_release_ack',
      sourceType: 'Entity',
      sourceEntity: new MockEntity({ typeId: 'minecraft:zombie' }),
      message: JSON.stringify({ playerId: 'player-ack-uuid', encounterId: 'enc-ack-1' }),
    });
    assert.ok(owner.getDynamicProperty('economy:grave_key_release_pending'), 'Untrusted ACK must not clear pending DP');

    // 2. Trusted Server ACK clears pending DP
    await scriptEventReceiveSignal.fire({
      id: 'economy:grave_key_release_ack',
      sourceType: 'Server',
      sourceEntity: null,
      sourceBlock: null,
      message: JSON.stringify({ playerId: 'player-ack-uuid', encounterId: 'enc-ack-1' }),
    });
    assert.equal(owner.getDynamicProperty('economy:grave_key_release_pending'), undefined, 'Trusted server ACK must clear pending DP');
  });

  it('player spawn retries unacknowledged pending release scriptevent', async () => {
    const { world, playerSpawnSignal } = createTestHarness();
    const dim = world.getDimension('minecraft:overworld');
    const player = new MockEntity({
      typeId: 'minecraft:player',
      id: 'player-retry-uuid',
      dimension: dim,
    });
    world.players = [player];

    const pending = {
      version: 1,
      encounterId: 'enc-retry-1',
      playerId: 'player-retry-uuid',
      quantity: 12,
      dimension: 'minecraft:overworld',
    };
    player.setDynamicProperty('economy:grave_key_release_pending', JSON.stringify(pending));

    await playerSpawnSignal.fire({ player });

    const retried = dim.commands.find((c) => c.startsWith('scriptevent economy:grave_key_released '));
    assert.ok(retried, 'Player spawn must retry unacknowledged pending emit');
    const parsed = JSON.parse(retried.slice('scriptevent economy:grave_key_released '.length));
    assert.equal(parsed.quantity, 12);
    // Still not cleared until server ACK
    assert.ok(player.getDynamicProperty('economy:grave_key_release_pending'));
  });

  it('player names are never command interpolated; only structured JSON serialized', async () => {
    const { world, breakGrave } = createTestHarness();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 90, y: 64, z: 90 });
    block.typeId = 'effect99:grave';

    const grave = dim.spawnEntity('entity:grave_inventory', { x: 90.5, y: 64.1, z: 90.5 });
    grave.addTag('player-injection-id');
    grave.inventory.setItem(0, new MockItemStack('minecraft:diamond', 1));

    const maliciousOwner = new MockEntity({
      typeId: 'minecraft:player',
      id: 'player-injection-id',
      name: 'BadName"; tellraw @a "hacked\n\r',
      dimension: dim,
    });
    maliciousOwner.inventory.setItem(0, new MockItemStack('effect99:key'));
    maliciousOwner.selectedSlotIndex = 0;

    maliciousOwner.location={...block.location};

    await breakGrave(maliciousOwner, block, false);

    const emitted = dim.commands.find((c) => c.startsWith('scriptevent economy:grave_key_released '));
    assert.ok(emitted);
    assert.ok(!emitted.includes('BadName'), 'Command must never interpolate player.name');
    assert.ok(!emitted.includes('tellraw'), 'Command must not have injected command text');
    assert.doesNotMatch(emitted, /[\r\n]/, 'Command must not contain unescaped line breaks');
  });

  it('cosmetic throws (playSound, spawnParticle, showHudNotice) do not suppress durable pending DP or event emit', async () => {
    const { world, breakGrave } = createTestHarness();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 12, y: 64, z: 22 });
    block.typeId = 'effect99:grave';

    const graveEntity = dim.spawnEntity('entity:grave_inventory', { x: 12.5, y: 64.1, z: 22.5 });
    graveEntity.id = 'grave-cosmetic-throw';
    graveEntity.addTag('player-cosmetic-throw');
    graveEntity.inventory.setItem(0, new MockItemStack('minecraft:diamond', 4));

    const player = new MockEntity({
      typeId: 'minecraft:player',
      id: 'player-cosmetic-throw',
      dimension: dim,
    });
    player.inventory.setItem(0, new MockItemStack('effect99:key'));
    player.selectedSlotIndex = 0;
    world.players = [player];

    world.playSound = () => {
      throw new Error('Cosmetic audio error');
    };
    dim.spawnParticle = () => {
      throw new Error('Cosmetic particle engine error');
    };
    player.onScreenDisplay.setActionBar = () => {
      throw new Error('ActionBar UI display error');
    };

    player.location={...block.location};

    await breakGrave(player, block, false);

    const pendingRaw = player.getDynamicProperty('economy:grave_key_release_pending');
    assert.ok(pendingRaw, 'Durable pending DP must be saved before cosmetic calls');
    const pending = JSON.parse(String(pendingRaw));
    assert.equal(pending.quantity, 4);
    assert.equal(pending.playerId, 'player-cosmetic-throw');

    const emitted = dim.commands.find((c) => c.startsWith('scriptevent economy:grave_key_released '));
    assert.ok(emitted, 'Scriptevent must be emitted before or regardless of cosmetic throws');
    assert.equal(block.typeId, 'minecraft:air');
    assert.deepEqual(graveEntity.triggeredEvents, []);
    assert.equal(graveEntity.removed,true);
  });

  it('undefined cleanup readback cannot revoke an already verified item transfer', async () => {
    const { world, breakGrave } = createTestHarness();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 15, y: 64, z: 25 });
    block.typeId = 'effect99:grave';

    const graveEntity = dim.spawnEntity('entity:grave_inventory', { x: 15.5, y: 64.1, z: 25.5 });
    graveEntity.id = 'grave-unloaded';
    graveEntity.addTag('player-unloaded');
    graveEntity.inventory.setItem(0, new MockItemStack('minecraft:diamond', 5));

    const player = new MockEntity({
      typeId: 'minecraft:player',
      id: 'player-unloaded',
      dimension: dim,
    });
    player.inventory.setItem(0, new MockItemStack('effect99:key'));
    player.selectedSlotIndex = 0;

    dim.getBlock = () => undefined;

    player.location={...block.location};

    await breakGrave(player, block, false);

    assert.ok(player.getDynamicProperty('economy:grave_key_release_pending'));
    assert.equal(dim.commands.filter((c) => c.startsWith('scriptevent economy:grave_key_released')).length, 1);
  });

  it('non-air cleanup readback preserves native transfer proof and does not repeat delivery', async () => {
    const { world, breakGrave } = createTestHarness();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 18, y: 64, z: 28 });
    block.typeId = 'effect99:grave';

    const graveEntity = dim.spawnEntity('entity:grave_inventory', { x: 18.5, y: 64.1, z: 28.5 });
    graveEntity.id = 'grave-non-air';
    graveEntity.addTag('player-non-air');
    graveEntity.inventory.setItem(0, new MockItemStack('minecraft:diamond', 2));

    const player = new MockEntity({
      typeId: 'minecraft:player',
      id: 'player-non-air',
      dimension: dim,
    });
    player.inventory.setItem(0, new MockItemStack('effect99:key'));
    player.selectedSlotIndex = 0;

    dim.getBlock = (loc) => new MockBlock({ typeId: 'minecraft:stone', location: loc, dimension: dim });

    player.location={...block.location};

    await breakGrave(player, block, false);

    assert.ok(player.getDynamicProperty('economy:grave_key_release_pending'));
    assert.equal(dim.commands.filter((c) => c.startsWith('scriptevent economy:grave_key_released')).length, 1);
  });

  it('invalid stack amount (string, NaN, <= 0) does not fall back to 1 and fails closed for milestone', async () => {
    const { world, breakGrave } = createTestHarness();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 22, y: 64, z: 32 });
    block.typeId = 'effect99:grave';

    const graveEntity = dim.spawnEntity('entity:grave_inventory', { x: 22.5, y: 64.1, z: 32.5 });
    graveEntity.id = 'grave-bad-amount';
    graveEntity.addTag('player-bad-amount');

    const badStack = new MockItemStack('minecraft:diamond', 'not-a-number');
    graveEntity.inventory.setItem(0, badStack);

    const player = new MockEntity({
      typeId: 'minecraft:player',
      id: 'player-bad-amount',
      dimension: dim,
    });
    player.inventory.setItem(0, new MockItemStack('effect99:key'));
    player.selectedSlotIndex = 0;

    player.location={...block.location};

    await breakGrave(player, block, false);

    assert.equal(block.typeId, 'effect99:grave');
    assert.deepEqual(graveEntity.triggeredEvents, []);
    assert.notEqual(graveEntity.removed,true);
    assert.equal(player.getDynamicProperty('economy:grave_key_release_pending'), undefined);
    assert.equal(dim.commands.filter((c) => c.startsWith('scriptevent economy:grave_key_released')).length, 0);
  });

  it('payload exceeding 1024 UTF-8 budget or caps fails closed milestone only', async () => {
    const { world, breakGrave } = createTestHarness();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 24, y: 64, z: 34 });
    block.typeId = 'effect99:grave';

    const graveEntity = dim.spawnEntity('entity:grave_inventory', { x: 24.5, y: 64.1, z: 34.5 });
    graveEntity.id = 'huge-grave-id-' + 'x'.repeat(1200);
    graveEntity.addTag('player-oversized');
    graveEntity.inventory.setItem(0, new MockItemStack('minecraft:diamond', 1));

    const player = new MockEntity({
      typeId: 'minecraft:player',
      id: 'player-oversized',
      dimension: dim,
    });
    player.inventory.setItem(0, new MockItemStack('effect99:key'));
    player.selectedSlotIndex = 0;

    player.location={...block.location};

    await breakGrave(player, block, false);

    assert.equal(block.typeId, 'minecraft:air');
    assert.deepEqual(graveEntity.triggeredEvents, []);
    assert.equal(graveEntity.removed,true);
    assert.equal(player.getDynamicProperty('economy:grave_key_release_pending'), undefined);
    assert.equal(dim.commands.filter((c) => c.startsWith('scriptevent economy:grave_key_released')).length, 0);
  });

  it('world orphan fallback reloads on spawn/retry, promotes to player pending, and clears on exact ACK', async () => {
    const { world, system, playerSpawnSignal, scriptEventReceiveSignal } = createTestHarness();
    const dim = world.getDimension('minecraft:overworld');
    const player = new MockEntity({
      typeId: 'minecraft:player',
      id: 'player-orphan-test',
      dimension: dim,
    });
    world.players = [player];

    const orphanPayload = {
      version: 1,
      encounterId: 'orphan-enc-42',
      graveId: 'grave-orphan-42',
      graveIds: ['grave-orphan-42'],
      playerId: 'player-orphan-test',
      player: 'player-orphan-test',
      dimension: 'minecraft:overworld',
      quantity: 15,
      itemCount: 2,
      time: Date.now(),
      releasePhase: 'spawn_item_triggered',
      provenReleasePhase: 'spawn_item_triggered',
    };
    world.setDynamicProperty('economy:grave_orphan:player-orphan-test', JSON.stringify(orphanPayload));

    assert.equal(player.getDynamicProperty('economy:grave_key_release_pending'), undefined);

    // Periodic HUD retry triggers promotion
    system.intervals.forEach(({ fn }) => fn());

    const promotedRaw = player.getDynamicProperty('economy:grave_key_release_pending');
    assert.ok(promotedRaw, 'Orphan should be promoted to player pending during HUD interval retry');
    const parsedPromoted = JSON.parse(String(promotedRaw));
    assert.equal(parsedPromoted.encounterId, 'orphan-enc-42');
    assert.equal(parsedPromoted.quantity, 15);

    assert.ok(dim.commands.some((c) => c.startsWith('scriptevent economy:grave_key_released ')));

    // Blank / missing encounterId in ACK must NOT clear
    await scriptEventReceiveSignal.fire({
      id: 'economy:grave_key_release_ack',
      sourceType: 'Server',
      sourceEntity: null,
      sourceBlock: null,
      message: JSON.stringify({ playerId: 'player-orphan-test' }),
    });
    assert.ok(player.getDynamicProperty('economy:grave_key_release_pending'), 'Blank encounterId in ACK must NOT clear pending DP');
    assert.ok(world.getDynamicProperty('economy:grave_orphan:player-orphan-test'), 'Blank encounterId in ACK must NOT clear orphan DP');

    // Stale encounterId in ACK must NOT clear
    await scriptEventReceiveSignal.fire({
      id: 'economy:grave_key_release_ack',
      sourceType: 'Server',
      sourceEntity: null,
      sourceBlock: null,
      message: JSON.stringify({ playerId: 'player-orphan-test', encounterId: 'stale-other-encounter' }),
    });
    assert.ok(player.getDynamicProperty('economy:grave_key_release_pending'), 'Stale encounterId in ACK must NOT clear pending DP');

    // Exact matching trusted Server ACK clears BOTH player pending and world orphan DP!
    await scriptEventReceiveSignal.fire({
      id: 'economy:grave_key_release_ack',
      sourceType: 'Server',
      sourceEntity: null,
      sourceBlock: null,
      message: JSON.stringify({ playerId: 'player-orphan-test', encounterId: 'orphan-enc-42' }),
    });
    assert.equal(player.getDynamicProperty('economy:grave_key_release_pending'), undefined, 'Matching ACK clears player pending');
    assert.equal(world.getDynamicProperty('economy:grave_orphan:player-orphan-test'), undefined, 'Matching ACK clears world orphan DP');
  });

  it('orphan fallback with corrupted/invalid schema is rejected without promotion or emit', async () => {
    const { world, playerSpawnSignal } = createTestHarness();
    const dim = world.getDimension('minecraft:overworld');
    const player = new MockEntity({
      typeId: 'minecraft:player',
      id: 'player-bad-orphan',
      dimension: dim,
    });
    world.players = [player];

    world.setDynamicProperty('economy:grave_orphan:player-bad-orphan', JSON.stringify({
      version: 1,
      encounterId: 'bad-enc',
      playerId: 'different-player',
      quantity: -10,
    }));

    await playerSpawnSignal.fire({ player });

    assert.equal(player.getDynamicProperty('economy:grave_key_release_pending'), undefined);
    assert.equal(dim.commands.filter((c) => c.startsWith('scriptevent economy:grave_key_released')).length, 0);
  });
});
