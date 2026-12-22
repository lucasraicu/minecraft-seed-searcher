import { hudClientPrelude } from './helpers/hud_client_inline.mjs';
import {installGraveRecovery} from './grave_recovery_vm.mjs';
import test from 'node:test';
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
  moveItem(fromSlot, toSlot, targetContainer) {
    const item = this.getItem(fromSlot);
    if (item) {
      targetContainer.setItem(toSlot, item);
      this.setItem(fromSlot, undefined);
    }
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
  getTags() {
    return Array.from(this.tags);
  }
  setDynamicProperty(key, val) {
    this.dynamicProperties.set(key, val);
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
    this.sentScriptEvents = [];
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
  clone() {
    const item = new MockItemStack(this.typeId, this.amount);
    item._lore = [...this._lore];
    item.lockMode = this.lockMode;
    item.keepOnDeath = this.keepOnDeath;
    return item;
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

function createGraveModule() {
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

  // Strip import from actual vendor/grave/scripts/grave.js
  const strippedSource = rawSource.replace(/^\s*import\s+.*?;?\s*$/gm, '// [stripped import]');

  // Execute entire module in vm
  installGraveRecovery(context);
  vm.runInContext(hudClientPrelude() + strippedSource, context);

  return {
    context,
    world,
    system,
    rawSource,
    strippedSource,
    // Captured functions directly from context
    syncGraveOwnerLabel: context.syncGraveOwnerLabel,
    breakGrave: context.breakGrave,
    graveInventories: context.graveInventories,
    centerCoords: context.centerCoords,
    // Captured event signals
    playerBreakBlockSignal: world.beforeEvents.playerBreakBlock,
    scriptEventReceiveSignal: system.afterEvents.scriptEventReceive,
    itemStartUseOnSignal: world.afterEvents.itemStartUseOn,
    entityHitBlockSignal: world.afterEvents.entityHitBlock,
    entityDieSignal: world.afterEvents.entityDie,
    beforeWorldInitSignal: world.beforeEvents.worldInitialize,
    afterWorldInitSignal: world.afterEvents.worldInitialize,
  };
}

test('VM module initialization: imports stripped and actual handlers captured without production changes', async () => {
  const { strippedSource, syncGraveOwnerLabel, breakGrave, playerBreakBlockSignal } = createGraveModule();
  assert.ok(!strippedSource.includes('import { world'));
  assert.equal(typeof syncGraveOwnerLabel, 'function');
  assert.equal(typeof breakGrave, 'function');
  assert.equal(playerBreakBlockSignal.subscribers.length, 1);
});

test('canonical Player.name labels when nameTag blank', async (t) => {
  await t.test('syncGraveOwnerLabel sets canonical name when nameTag blank', async () => {
    const { syncGraveOwnerLabel } = createGraveModule();
    const graveEntity = new MockEntity({ typeId: 'entity:grave_inventory' });
    graveEntity.nameTag = '';

    const owner = new MockEntity({
      typeId: 'minecraft:player',
      id: 'player-steve',
      name: 'Steve',
    });
    owner.nameTag = '';

    syncGraveOwnerLabel(graveEntity, owner);

    assert.equal(graveEntity.nameTag, "§eSteve's Grave§r\n§7R.I.P");
    assert.equal(graveEntity.getDynamicProperty('owner_name'), 'Steve');
  });

  await t.test('uses canonical Player.name even if player.nameTag has custom title', async () => {
    const { syncGraveOwnerLabel } = createGraveModule();
    const graveEntity = new MockEntity({ typeId: 'entity:grave_inventory' });
    graveEntity.nameTag = '';

    const owner = new MockEntity({
      typeId: 'minecraft:player',
      id: 'player-steve',
      name: 'SteveCanonical',
    });
    owner.nameTag = 'Nickname_Tag_Title';

    syncGraveOwnerLabel(graveEntity, owner);

    assert.equal(graveEntity.nameTag, "§eSteveCanonical's Grave§r\n§7R.I.P");
    assert.equal(graveEntity.getDynamicProperty('owner_name'), 'SteveCanonical');
  });

  await t.test('preserves existing saved dynamic property if already known', async () => {
    const { syncGraveOwnerLabel } = createGraveModule();
    const graveEntity = new MockEntity({ typeId: 'entity:grave_inventory' });
    graveEntity.setDynamicProperty('owner_name', 'SavedSteve');
    graveEntity.nameTag = '';

    syncGraveOwnerLabel(graveEntity, undefined);

    assert.equal(graveEntity.nameTag, "§eSavedSteve's Grave§r\n§7R.I.P");
  });
});

test('legacy online/offline owner resolution on later immovable event', async (t) => {
  await t.test('offline player resolution parses legacy nameTag format', async () => {
    const { scriptEventReceiveSignal } = createGraveModule();
    const graveEntity = new MockEntity({
      typeId: 'entity:grave_inventory',
      location: { x: 50.5, y: 70.1, z: 80.5 },
    });
    graveEntity.nameTag = '§cOldLegend§r\nR.I.P';
    graveEntity.setDynamicProperty('coords', { x: 50.5, y: 70.1, z: 80.5 });

    await scriptEventReceiveSignal.fire({
      id: 'grave:immovable',
      sourceEntity: graveEntity,
    });

    assert.equal(graveEntity.nameTag, "§eOldLegend's Grave§r\n§7R.I.P");
  });

  await t.test('legacy nameTag with embedded section formatting codes is cleansed', async () => {
    const { scriptEventReceiveSignal } = createGraveModule();
    const graveEntity = new MockEntity({
      typeId: 'entity:grave_inventory',
      location: { x: 50.5, y: 70.1, z: 80.5 },
    });
    graveEntity.nameTag = '§c§lBoldHero§r\nR.I.P';

    await scriptEventReceiveSignal.fire({
      id: 'grave:immovable',
      sourceEntity: graveEntity,
    });

    assert.equal(graveEntity.nameTag, "§eBoldHero's Grave§r\n§7R.I.P");
  });

  await t.test('online player resolution discovers online player via grave tag and caches canonical property', async () => {
    const { world, scriptEventReceiveSignal } = createGraveModule();
    const graveEntity = new MockEntity({
      typeId: 'entity:grave_inventory',
      location: { x: 10.5, y: 64.1, z: 20.5 },
    });
    graveEntity.nameTag = '§cOldName§r\nR.I.P';
    graveEntity.addTag('player-online-uuid');

    const onlinePlayer = new MockEntity({
      typeId: 'minecraft:player',
      id: 'player-online-uuid',
      name: 'ModernHero',
    });
    world.players = [onlinePlayer];

    await scriptEventReceiveSignal.fire({
      id: 'grave:immovable',
      sourceEntity: graveEntity,
    });

    assert.equal(graveEntity.getDynamicProperty('owner_name'), 'ModernHero');
    assert.equal(graveEntity.nameTag, "§eModernHero's Grave§r\n§7R.I.P");
  });

  await t.test('offline player without legacy name or saved property falls back to pending', async () => {
    const { scriptEventReceiveSignal } = createGraveModule();
    const graveEntity = new MockEntity({
      typeId: 'entity:grave_inventory',
      location: { x: 0, y: 0, z: 0 },
    });
    graveEntity.nameTag = '';

    await scriptEventReceiveSignal.fire({
      id: 'grave:immovable',
      sourceEntity: graveEntity,
    });

    assert.equal(graveEntity.nameTag, '§eGravestone§r\n§7Owner name pending');
  });

  await t.test('teleports grave entity to coords on immovable event', async () => {
    const { scriptEventReceiveSignal } = createGraveModule();
    const graveEntity = new MockEntity({
      typeId: 'entity:grave_inventory',
      location: { x: 100, y: 100, z: 100 },
    });
    graveEntity.setDynamicProperty('coords', { x: 12.5, y: 64.1, z: 15.5 });

    await scriptEventReceiveSignal.fire({
      id: 'grave:immovable',
      sourceEntity: graveEntity,
    });

    assert.deepEqual(graveEntity.location, { x: 12.5, y: 64.1, z: 15.5 });
  });

  await t.test('grave:model event sets block permutation destructible state 1', async () => {
    const { scriptEventReceiveSignal } = createGraveModule();
    const graveEntity = new MockEntity({
      typeId: 'entity:grave_inventory',
    });
    graveEntity.setProperty('grave:model', 2);

    await scriptEventReceiveSignal.fire({
      id: 'grave:model',
      sourceEntity: graveEntity,
    });

    assert.ok(
      graveEntity.commands.some((c) => c.includes('setblock ~ ~ ~ effect99:stone_grave ["block:destructible"=1]'))
    );
  });
});

test('owner ID tag authorization unaffected by displayname', async (t) => {
  await t.test('stranger spoofing display name is denied removal via breakGrave', async () => {
    const { world, breakGrave } = createGraveModule();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 20, y: 64, z: 20 });
    block.typeId = 'effect99:grave';

    const graveEntity = dim.spawnEntity('entity:grave_inventory', { x: 20.5, y: 64.1, z: 20.5 });
    graveEntity.addTag('genuine-owner-uuid');

    const stranger = new MockEntity({
      typeId: 'minecraft:player',
      id: 'stranger-uuid',
      name: 'GenuineOwner',
      dimension: dim,
    });
    stranger.nameTag = 'GenuineOwner';

    stranger.location={...block.location};

    await breakGrave(stranger, block);

    assert.equal(stranger.onScreenDisplay.actionBar, '§cYou are not the owner of this gravestone.');
    assert.equal(block.typeId, 'effect99:grave');
  });

  await t.test('stranger spoofing display name is denied removal via itemStartUseOn and entityHitBlock signals', async () => {
    const { world, itemStartUseOnSignal, entityHitBlockSignal } = createGraveModule();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 25, y: 64, z: 25 });
    block.typeId = 'effect99:wooden_grave';

    const graveEntity = dim.spawnEntity('entity:grave_inventory', { x: 25.5, y: 64.1, z: 25.5 });
    graveEntity.addTag('genuine-owner-uuid');

    const stranger = new MockEntity({
      typeId: 'minecraft:player',
      id: 'stranger-uuid-2',
      name: 'GenuineOwner',
      dimension: dim,
    });

    // 1. itemStartUseOn
    await itemStartUseOnSignal.fire({ source: stranger, block });
    assert.equal(stranger.onScreenDisplay.actionBar, '§cYou are not the owner of this gravestone.');

    stranger.onScreenDisplay.actionBar = '';

    // 2. entityHitBlock
    await entityHitBlockSignal.fire({ damagingEntity: stranger, hitBlock: block });
    assert.equal(stranger.onScreenDisplay.actionBar, '§cYou are not the owner of this gravestone.');
  });

  await t.test('owner who renamed display name retains authorization', async () => {
    const { world, breakGrave } = createGraveModule();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 30, y: 64, z: 30 });
    block.typeId = 'effect99:grave';

    const graveEntity = dim.spawnEntity('entity:grave_inventory', { x: 30.5, y: 64.1, z: 30.5 });
    graveEntity.addTag('genuine-owner-uuid');

    const owner = new MockEntity({
      typeId: 'minecraft:player',
      id: 'genuine-owner-uuid',
      name: 'CompletelyDifferentName',
      dimension: dim,
    });

    const keyItem = new MockItemStack('effect99:key');
    keyItem.setLore(['§r§9Place of death: §c30, 64, 30', '§r§8minecraft:overworld']);
    owner.inventory.setItem(0, keyItem);
    owner.selectedSlotIndex = 0;

    owner.location={...block.location};

    await breakGrave(owner, block);

    assert.notEqual(owner.onScreenDisplay.actionBar, '§cYou are not the owner of this gravestone.');
    assert.equal(graveEntity.removed,true);
    assert.deepEqual(graveEntity.triggeredEvents,[]);
    assert.equal(block.typeId, 'minecraft:air');
  });
});

test('all nine block types across 3 dimensions cancel mining for active/locked graves including OP', async () => {
  const { world, playerBreakBlockSignal } = createGraveModule();

  const nineGraves = [
    'effect99:grave',
    'effect99:wooden_grave',
    'effect99:stone_grave',
    'effect99:stone_cross_grave',
    'effect99:stone_slab_grave',
    'effect99:blackstone_grave',
    'effect99:golden_blackstone_grave',
    'effect99:golden_cross_netherite_grave',
    'effect99:golden_netherite_grave',
  ];

  const threeDimensions = ['minecraft:overworld', 'minecraft:the_nether', 'minecraft:the_end'];

  let combinationsTested = 0;

  for (const dimId of threeDimensions) {
    const dim = world.getDimension(dimId);

    for (const graveTypeId of nineGraves) {
      // 1. Active grave with entity
      const activeBlock = dim.getBlock({ x: 10, y: 64, z: 10 });
      activeBlock.typeId = graveTypeId;
      dim.entities = [
        new MockEntity({
          typeId: 'entity:grave_inventory',
          location: { x: 10.5, y: 64.1, z: 10.5 },
          dimension: dim,
        }),
      ];

      const opPlayer = new MockEntity({
        typeId: 'minecraft:player',
        id: 'op-admin-1',
        name: 'ServerAdmin',
        dimension: dim,
      });
      opPlayer.addTag('admin');
      opPlayer.addTag('operator');
      opPlayer.playerPermissionLevel = 'Operator';

      const activeEvent = {
        block: activeBlock,
        player: opPlayer,
        cancel: false,
      };

      await playerBreakBlockSignal.fire(activeEvent);
      assert.equal(activeEvent.cancel, true, `Active grave ${graveTypeId} in ${dimId} must cancel mining for OP`);

      // 2. Locked grave without entity (block:destructible === 1)
      dim.entities = [];
      const lockedBlock = dim.getBlock({ x: 20, y: 64, z: 20 });
      lockedBlock.typeId = graveTypeId;
      lockedBlock.permutation = new MockBlockPermutation({ 'block:destructible': 1 });

      const lockedEvent = {
        block: lockedBlock,
        player: opPlayer,
        cancel: false,
      };

      await playerBreakBlockSignal.fire(lockedEvent);
      assert.equal(lockedEvent.cancel, true, `Locked grave ${graveTypeId} in ${dimId} must cancel mining for OP`);

      combinationsTested++;
    }
  }

  assert.equal(combinationsTested, 27);

  // Negative control: non-grave blocks are not affected
  const overworld = world.getDimension('minecraft:overworld');
  const normalStoneBlock = overworld.getBlock({ x: 99, y: 64, z: 99 });
  normalStoneBlock.typeId = 'minecraft:stone';
  const stoneBreakEvent = {
    block: normalStoneBlock,
    player: new MockEntity({ typeId: 'minecraft:player' }),
    cancel: false,
  };
  await playerBreakBlockSignal.fire(stoneBreakEvent);
  assert.equal(stoneBreakEvent.cancel, false, 'Non-grave block mining must not be cancelled');
});

test('deferred messaging only after before-event', async () => {
  const { world, system, playerBreakBlockSignal } = createGraveModule();
  const dim = world.getDimension('minecraft:overworld');
  const block = dim.getBlock({ x: 5, y: 64, z: 5 });
  block.typeId = 'effect99:grave';
  dim.entities = [
    new MockEntity({
      typeId: 'entity:grave_inventory',
      location: { x: 5.5, y: 64.1, z: 5.5 },
      dimension: dim,
    }),
  ];

  const player = new MockEntity({
    typeId: 'minecraft:player',
    id: 'miner-1',
    name: 'Miner',
    dimension: dim,
  });

  const event = {
    block,
    player,
    cancel: false,
  };

  await playerBreakBlockSignal.fire(event);

  // Synchronous before-event outcome
  assert.equal(event.cancel, true);
  assert.equal(player.onScreenDisplay.actionBar, '', 'Action bar message must NOT be sent synchronously in beforeEvent');
  assert.equal(system.runQueue.length, 1);

  // Deferred flush
  await system.flush();
  assert.equal(player.onScreenDisplay.actionBar, '§cYou are not the owner of this gravestone.');
});

test('decorative unlocked noentity allowed', async (t) => {
  await t.test('mining unlocked grave without entity is allowed', async () => {
    const { world, playerBreakBlockSignal } = createGraveModule();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 40, y: 64, z: 40 });
    block.typeId = 'effect99:grave';
    block.permutation = new MockBlockPermutation({ 'block:destructible': 0 });
    dim.entities = [];

    const player = new MockEntity({
      typeId: 'minecraft:player',
      id: 'p1',
      dimension: dim,
    });

    const event = {
      block,
      player,
      cancel: false,
    };

    await playerBreakBlockSignal.fire(event);
    assert.equal(event.cancel, false, 'Decorative unlocked grave mining must not be cancelled');
  });

  await t.test('breakGrave on unlocked grave without entity confirms unlocked status', async () => {
    const { world, breakGrave } = createGraveModule();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 45, y: 64, z: 45 });
    block.typeId = 'effect99:grave';
    block.permutation = new MockBlockPermutation({ 'block:destructible': 0 });
    dim.entities = [];

    const player = new MockEntity({
      typeId: 'minecraft:player',
      id: 'p1',
      dimension: dim,
    });

    const keyItem = new MockItemStack('effect99:key');
    player.inventory.setItem(0, keyItem);
    player.selectedSlotIndex = 0;

    player.location={...block.location};

    await breakGrave(player, block);
    assert.equal(player.onScreenDisplay.actionBar, '§7There are no stored items in this decorative gravestone.');
    assert.equal(block.permutation.getState('block:destructible'), 0);
  });
});

test('locked missingentity fails closed', async (t) => {
  await t.test('playerBreakBlock cancels mining if entity is missing and block:destructible is 1', async () => {
    const { world, playerBreakBlockSignal } = createGraveModule();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 50, y: 64, z: 50 });
    block.typeId = 'effect99:grave';
    block.permutation = new MockBlockPermutation({ 'block:destructible': 1 });
    dim.entities = [];

    const event = {
      block,
      player: new MockEntity({ typeId: 'minecraft:player', dimension: dim }),
      cancel: false,
    };

    await playerBreakBlockSignal.fire(event);
    assert.equal(event.cancel, true);
  });

  await t.test('breakGrave displays unavailable message and fails closed when entity is missing', async () => {
    const { world, breakGrave } = createGraveModule();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 55, y: 64, z: 55 });
    block.typeId = 'effect99:grave';
    block.permutation = new MockBlockPermutation({ 'block:destructible': 1 });
    dim.entities = [];

    const player = new MockEntity({
      typeId: 'minecraft:player',
      id: 'p1',
      dimension: dim,
    });

    player.location={...block.location};

    await breakGrave(player, block);
    assert.equal(player.onScreenDisplay.actionBar, '§cGrave ownership is unavailable; try again after the area loads.');
    assert.equal(block.permutation.getState('block:destructible'), 1);
  });

  await t.test('state lookup exception fails closed during playerBreakBlock', async () => {
    const { playerBreakBlockSignal } = createGraveModule();
    const faultyBlock = {
      typeId: 'effect99:grave',
      get dimension() {
        throw new Error('Chunk unloaded');
      },
    };

    const event = {
      block: faultyBlock,
      player: new MockEntity({ typeId: 'minecraft:player' }),
      cancel: false,
    };

    await playerBreakBlockSignal.fire(event);
    assert.equal(event.cancel, true, 'Mining must cancel on failed ownership lookup');
  });
});

test('stranger with normalkey/admin_key/admin tag cannot remove', async (t) => {
  await t.test('stranger with matching coords normal key is rejected', async () => {
    const { world, breakGrave } = createGraveModule();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 60, y: 64, z: 60 });
    block.typeId = 'effect99:grave';

    const graveEntity = dim.spawnEntity('entity:grave_inventory', { x: 60.5, y: 64.1, z: 60.5 });
    graveEntity.addTag('rightful-owner-id');

    const stranger = new MockEntity({
      typeId: 'minecraft:player',
      id: 'stranger-id',
      name: 'StrangerAdmin',
      dimension: dim,
    });
    stranger.addTag('admin');
    stranger.addTag('operator');
    stranger.playerPermissionLevel = 'Operator';

    const normalKey = new MockItemStack('effect99:key');
    normalKey.setLore(['§r§9Place of death: §c60, 64, 60', '§r§8minecraft:overworld']);
    stranger.inventory.setItem(0, normalKey);
    stranger.selectedSlotIndex = 0;

    stranger.location={...block.location};

    await breakGrave(stranger, block);
    assert.equal(stranger.onScreenDisplay.actionBar, '§cYou are not the owner of this gravestone.');
    assert.equal(graveEntity.triggeredEvents.length, 0);
    assert.equal(dim.commands.length, 0);
    assert.notEqual(stranger.inventory.getItem(0), undefined);
  });

  await t.test('stranger with admin key variant lore is rejected', async () => {
    const { world, breakGrave } = createGraveModule();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 62, y: 64, z: 62 });
    block.typeId = 'effect99:grave';

    const graveEntity = dim.spawnEntity('entity:grave_inventory', { x: 62.5, y: 64.1, z: 62.5 });
    graveEntity.addTag('rightful-owner-id');

    const stranger = new MockEntity({
      typeId: 'minecraft:player',
      id: 'stranger-id-2',
      name: 'ServerAdmin',
      dimension: dim,
    });
    stranger.addTag('admin');

    const adminKey = new MockItemStack('effect99:key');
    adminKey.setLore(['§r§9Admin Master Key', '§r§8minecraft:overworld']);
    stranger.inventory.setItem(0, adminKey);
    stranger.selectedSlotIndex = 0;

    stranger.location={...block.location};

    await breakGrave(stranger, block);
    assert.equal(stranger.onScreenDisplay.actionBar, '§cYou are not the owner of this gravestone.');
    assert.equal(graveEntity.triggeredEvents.length, 0);
  });
});

test('owner correct boundkey can original retrieval', async (t) => {
  await t.test('retrieves items, spawns particles, plays sounds, and retains reusable key', async () => {
    const { world, breakGrave } = createGraveModule();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 70, y: 65, z: 80 });
    block.typeId = 'effect99:grave';

    const graveEntity = dim.spawnEntity('entity:grave_inventory', { x: 70.5, y: 65.1, z: 80.5 });
    graveEntity.addTag('retrieval-owner-id');

    const owner = new MockEntity({
      typeId: 'minecraft:player',
      id: 'retrieval-owner-id',
      name: 'RetrievalOwner',
      dimension: dim,
    });

    const boundKey = new MockItemStack('effect99:key');
    boundKey.setLore(['§r§9Place of death: §c70, 65, 80', '§r§8minecraft:overworld']);
    owner.inventory.setItem(0, boundKey);
    owner.selectedSlotIndex = 0;

    owner.location={...block.location};

    await breakGrave(owner, block);

    assert.equal(graveEntity.removed,true);
    assert.deepEqual(graveEntity.triggeredEvents,[]);
    assert.equal(block.typeId, 'minecraft:air');
    assert.ok(world.sounds.some((s) => s.id === 'random.break'));
    assert.ok(world.sounds.some((s) => s.id === 'block.end_portal.spawn'));
    assert.equal(dim.particles.length, 12);
    assert.equal(dim.particles[0].name, 'effect99:souls');
    assert.equal(owner.inventory.getItem(0), boundKey, 'Reusable key must remain in selected slot');
  });

  await t.test('owner can retrieve with a key pointing at a different grave', async () => {
    const { world, breakGrave } = createGraveModule();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 75, y: 65, z: 85 });
    block.typeId = 'effect99:grave';

    const graveEntity = dim.spawnEntity('entity:grave_inventory', { x: 75.5, y: 65.1, z: 85.5 });
    graveEntity.addTag('owner-key-check');

    const owner = new MockEntity({
      typeId: 'minecraft:player',
      id: 'owner-key-check',
      dimension: dim,
    });

    const wrongKey = new MockItemStack('effect99:key');
    wrongKey.setLore(['§r§9Place of death: §c999, 999, 999', '§r§8minecraft:overworld']);
    owner.inventory.setItem(0, wrongKey);
    owner.selectedSlotIndex = 0;

    owner.location={...block.location};

    await breakGrave(owner, block);
    assert.equal(graveEntity.triggeredEvents.length, 0);
    assert.equal(graveEntity.removed,true);
    assert.equal(owner.inventory.getItem(0), wrongKey);
  });

  await t.test('owner can retrieve directly with an unbound key', async () => {
    const { world, breakGrave } = createGraveModule();
    const dim = world.getDimension('minecraft:overworld');
    const block = dim.getBlock({ x: 77, y: 65, z: 87 });
    block.typeId = 'effect99:grave';

    const graveEntity = dim.spawnEntity('entity:grave_inventory', { x: 77.5, y: 65.1, z: 87.5 });
    graveEntity.addTag('owner-unbound-check');

    const owner = new MockEntity({
      typeId: 'minecraft:player',
      id: 'owner-unbound-check',
      dimension: dim,
    });

    const unboundKey = new MockItemStack('effect99:key');
    owner.inventory.setItem(0, unboundKey);
    owner.selectedSlotIndex = 0;

    owner.location={...block.location};

    await breakGrave(owner, block);
    const updatedKey = owner.inventory.getItem(0);
    assert.equal(updatedKey, unboundKey);
    assert.deepEqual(graveEntity.triggeredEvents, []);
    assert.equal(graveEntity.removed,true);
  });
});

test('empty player death retains grave protection without issuing a key', async () => {
  const { world, playerBreakBlockSignal, entityDieSignal, breakGrave } = createGraveModule();
  const dim = world.getDimension('minecraft:overworld');

  const player = new MockEntity({
    typeId: 'minecraft:player',
    id: 'empty-death-player',
    name: 'EmptyPlayer',
    location: { x: 100, y: 64, z: 200 },
    dimension: dim,
  });
  player.levels = 0;

  // Inventory and equipment are empty
  assert.equal(player.inventory.getItem(0), undefined);

  // Fire death event
  await entityDieSignal.fire({ deadEntity: player });

  // 1. Grave entity spawned and tagged with owner id
  const entities = dim.getEntitiesAtBlockLocation({ x: 100, y: 64, z: 200 });
  const graveEntity = entities.find((e) => e.typeId === 'entity:grave_inventory');
  assert.ok(graveEntity, 'Grave entity must be created even on empty death');
  assert.ok(graveEntity.hasTag('empty-death-player'));
  assert.equal(graveEntity.nameTag, "§eEmptyPlayer's Grave§r\n§7R.I.P");

  // 2. Block has destructible state 1
  const block = dim.getBlock({ x: 100, y: 64, z: 200 });
  assert.equal(block.permutation.getState('block:destructible'), 1);

  // Item issuance is owned by Economy even if this is the player's first death.
  assert.equal(player.inventory.getItem(0), undefined);

  // 4. Mining is cancelled for anyone (protected grave)
  const breakEvent = {
    block,
    player: new MockEntity({ typeId: 'minecraft:player', dimension: dim }),
    cancel: false,
  };
  await playerBreakBlockSignal.fire(breakEvent);
  assert.equal(breakEvent.cancel, true);

  // Seed the item Economy would deliver, then verify normal owner recovery.
  const economyKey = new MockItemStack('effect99:key');
  player.inventory.setItem(0, economyKey);
  player.selectedSlotIndex = 0;
  player.location={...block.location};
  await breakGrave(player, block);
  assert.equal(graveEntity.removed,true);
    assert.deepEqual(graveEntity.triggeredEvents,[]);
  assert.equal(block.typeId, 'minecraft:air');
  assert.equal(player.inventory.getItem(0), economyKey, 'Owner retrieval retains the Economy-issued key');
});

test('worldInitialize and keepInventory registration handlers', async () => {
  const { world, beforeWorldInitSignal, afterWorldInitSignal } = createGraveModule();

  let registeredComponent = null;
  await beforeWorldInitSignal.fire({
    blockComponentRegistry: {
      registerCustomComponent: (name, comp) => {
        registeredComponent = { name, comp };
      },
    },
  });

  assert.equal(registeredComponent?.name, 'block:interact');
  assert.equal(typeof registeredComponent?.comp.onPlayerInteract, 'function');

  await afterWorldInitSignal.fire();
  assert.equal(world.gameRules.keepInventory, true);
  const overworld = world.getDimension('minecraft:overworld');
  assert.ok(overworld.commands.includes('gamerule keepinventory true'));
});

test('two deaths retain one reusable key that retrieves both graves, with duplicate events fenced', async () => {
  const { world, system, entityDieSignal, breakGrave } = createGraveModule();
  const dim = world.getDimension('minecraft:overworld');
  const owner = new MockEntity({ typeId: 'minecraft:player', id: 'two-deaths', name: 'Owner', dimension: dim, location: { x: 8, y: 64, z: 8 } });
  owner.inventory.setItem(0, new MockItemStack('effect99:key'));
  owner.inventory.setItem(4, new MockItemStack('minecraft:diamond', 3));
  await entityDieSignal.fire({ deadEntity: owner });
  const first = dim.getBlock(owner.location);
  const key = owner.inventory.getItem(0);
  assert.equal(key.typeId, 'effect99:key');
  owner.location = { x: 48, y: 64, z: 48 };
  owner.inventory.setItem(5, new MockItemStack('minecraft:iron_ingot', 4));
  await entityDieSignal.fire({ deadEntity: owner });
  const second = dim.getBlock(owner.location);
  const graves = dim.entities.filter(e => e.typeId === 'entity:grave_inventory');
  assert.equal(graves.length, 2);
  assert.equal(owner.inventory.slots.size, 1);
  assert.match(key.getLore()[0], /48, 64, 48/);
  assert.equal(graves[0].inventory.getItem(4).amount, 3);
  assert.equal(graves[1].inventory.getItem(5).amount, 4);
  owner.location={...first.location};
  await breakGrave(owner, first);
  owner.location={...first.location};
  await breakGrave(owner, first);
  owner.location={...second.location};
  await breakGrave(owner, second);
  assert.deepEqual(graves.map(g => g.removed), [true,true]);
  assert.deepEqual(graves.map(g=>g.triggeredEvents),[[],[]]);
  assert.equal(owner.inventory.getItem(0), key);
  // Tracker may see a removed latest grave; it must never destroy the reusable key.
  owner.location = { x: 48.5, y: 64.5, z: 48.5 };
  second.typeId = 'minecraft:air'; world.players = [owner];
  for (const timer of system.intervals) timer.fn();
  assert.equal(owner.inventory.getItem(0), key);
});

test('death with all 36 slots occupied by keys refreshes a key without losing inventory', async () => {
  const { world, entityDieSignal } = createGraveModule();
  const dim = world.getDimension('minecraft:overworld');
  const owner = new MockEntity({ typeId: 'minecraft:player', id: 'full-keys', name: 'Owner', dimension: dim, location: { x: 9, y: 64, z: 9 } });
  for (let i = 0; i < 36; i++) owner.inventory.setItem(i, new MockItemStack('effect99:key'));
  const keys = [...owner.inventory.slots.values()];
  await entityDieSignal.fire({ deadEntity: owner });
  assert.equal(owner.inventory.slots.size, 36);
  assert.deepEqual([...owner.inventory.slots.values()], keys);
  assert.match(owner.inventory.getItem(0).getLore()[0], /9, 64, 9/);
  assert.equal(dim.entities.filter(e => e.typeId === 'entity:grave_inventory').length, 1);
});

test('an admin key cannot retrieve even an owned grave; a normal key cannot retrieve mixed owners', async () => {
  const { world, breakGrave } = createGraveModule();
  const dim = world.getDimension('minecraft:overworld');
  const block = dim.getBlock({ x: 1, y: 64, z: 1 }); block.typeId = 'effect99:grave';
  const grave = dim.spawnEntity('entity:grave_inventory', block.location); grave.addTag('owner');
  const owner = new MockEntity({ typeId: 'minecraft:player', id: 'owner', dimension: dim });
  owner.inventory.setItem(0, new MockItemStack('effect99:admin_key'));
  owner.location={...block.location};
  await breakGrave(owner, block);
  assert.deepEqual(grave.triggeredEvents, []);
  const other = dim.spawnEntity('entity:grave_inventory', block.location); other.addTag('someone-else');
  owner.inventory.setItem(0, new MockItemStack('effect99:key'));
  owner.location={...block.location};
  await breakGrave(owner, block);
  assert.deepEqual(grave.triggeredEvents, []); assert.deepEqual(other.triggeredEvents, []);
});

test('legacy label remains visible across repeated updates while the owner is offline', async () => {
  const { syncGraveOwnerLabel } = createGraveModule();
  const grave = new MockEntity({ typeId: 'entity:grave_inventory' }); grave.nameTag = '§cLegacyOwner§r\nR.I.P';
  syncGraveOwnerLabel(grave); syncGraveOwnerLabel(grave);
  assert.equal(grave.nameTag, "§eLegacyOwner's Grave§r\n§7R.I.P");
  assert.equal(grave.getDynamicProperty('owner_name'), undefined);
});

test('death lore retains the verified protection of an existing key', async () => {
  const { world, entityDieSignal, breakGrave } = createGraveModule();
  const dim = world.getDimension('minecraft:overworld');
  const owner = new MockEntity({ typeId: 'minecraft:player', id: 'locked-owner', dimension: dim, location: { x: 3, y: 64, z: 3 } });
  owner.inventory.setItem(0, new MockItemStack('effect99:key'));
  await entityDieSignal.fire({ deadEntity: owner });
  const key = owner.inventory.getItem(0);
  assert.equal(key.lockMode, 'inventory'); // inventory mode permits rearranging slots
  assert.equal(key.keepOnDeath, true);
  owner.location={...dim.location};
  await breakGrave(owner, dim.getBlock(owner.location));
  assert.equal(owner.inventory.getItem(0), key);
  assert.equal(key.lockMode, 'inventory');
});

test('login and periodic migration protect existing keys in every inventory slot and offhand', async () => {
  const { world, system } = createGraveModule();
  const player = new MockEntity({ typeId: 'minecraft:player', dimension: world.getDimension('minecraft:overworld') });
  for (let i = 0; i < 36; i++) player.inventory.setItem(i, new MockItemStack('effect99:key'));
  const offhand = new MockItemStack('effect99:key'); offhand.setLore(['Existing locator']);
  player.equippable.setEquipment(EquipmentSlot.Offhand, offhand);
  world.afterEvents.playerSpawn.fire({ player });
  for (const key of [...player.inventory.slots.values(), offhand]) {
    assert.equal(key.lockMode, 'inventory'); assert.equal(key.keepOnDeath, true);
  }
  assert.deepEqual(offhand.getLore(), ['Existing locator']);
  const replacement = new MockItemStack('effect99:key'); player.inventory.setItem(35, replacement);
  const diamond = new MockItemStack('minecraft:diamond'); player.inventory.setItem(4, diamond);
  world.players = [player]; for (const timer of system.intervals) timer.fn();
  assert.equal(replacement.lockMode, 'inventory'); assert.equal(replacement.keepOnDeath, true);
  assert.equal(diamond.lockMode, 'none'); assert.equal(diamond.keepOnDeath, false);
  assert.equal(player.inventory.slots.size, 36);
});

test('a key in the offhand stays with the player through death without creating another key', async () => {
  const { world, entityDieSignal } = createGraveModule();
  const dim = world.getDimension('minecraft:overworld');
  const owner = new MockEntity({ typeId: 'minecraft:player', id: 'offhand-owner', dimension: dim, location: { x: 5, y: 64, z: 5 } });
  const key = new MockItemStack('effect99:key'); owner.equippable.setEquipment(EquipmentSlot.Offhand, key);
  await entityDieSignal.fire({ deadEntity: owner });
  assert.equal(owner.inventory.slots.size, 0);
  assert.equal(owner.equippable.slots.get(EquipmentSlot.Offhand), key);
  assert.equal(key.lockMode, 'inventory'); assert.equal(key.keepOnDeath, true);
  assert.match(key.getLore()[0], /5, 64, 5/);
  const grave = dim.entities.find(e => e.typeId === 'entity:grave_inventory');
  assert.equal([...grave.inventory.slots.values()].some(i => i.typeId === 'effect99:key'), false);
});

test('the four access items stay with the player and remain absent from the grave', async () => {
  const {world,entityDieSignal}=createGraveModule(),dim=world.getDimension('minecraft:overworld');
  const owner=new MockEntity({typeId:'minecraft:player',id:'access-item-owner',dimension:dim,location:{x:8,y:64,z:8}});
  const protectedIds=['economy:bank_card','ba:advancements_book','effect99:key','economy:rules_guide'];
  const items=protectedIds.map(id=>new MockItemStack(id));
  items.forEach((item,slot)=>owner.inventory.setItem(slot,item));
  owner.inventory.setItem(4,new MockItemStack('minecraft:diamond',3));
  await entityDieSignal.fire({deadEntity:owner});
  assert.deepEqual([...owner.inventory.slots.values()].map(item=>item.typeId),protectedIds);
  const grave=dim.entities.find(entity=>entity.typeId==='entity:grave_inventory');
  assert.ok(grave);
  assert.deepEqual([...grave.inventory.slots.values()].map(item=>item.typeId),['minecraft:diamond']);
});

test('bounty compasses stay outside grave custody so economy death cleanup can reach inventory and offhand',async ()=>{
  const {world,entityDieSignal}=createGraveModule(),dim=world.getDimension('minecraft:overworld');
  const owner=new MockEntity({typeId:'minecraft:player',id:'compass-owner',dimension:dim,location:{x:8,y:64,z:8}});
  const carried=new MockItemStack('economy:bounty_compass'),offhand=new MockItemStack('economy:bounty_compass');
  for(const item of [carried,offhand]){item.lockMode='inventory';item.keepOnDeath=true;}
  owner.inventory.setItem(0,carried);owner.inventory.setItem(1,new MockItemStack('minecraft:diamond',3));
  owner.equippable.setEquipment(EquipmentSlot.Offhand,offhand);
  await entityDieSignal.fire({deadEntity:owner});
  assert.equal(owner.inventory.getItem(0),carried);
  assert.equal(owner.equippable.slots.get(EquipmentSlot.Offhand),offhand);
  const grave=dim.entities.find(entity=>entity.typeId==='entity:grave_inventory');
  assert.ok(grave);assert.equal([...grave.inventory.slots.values()].some(item=>item.typeId==='economy:bounty_compass'),false);
  assert.equal([...grave.inventory.slots.values()].find(item=>item.typeId==='minecraft:diamond')?.amount,3);
});

test('owner digging with a tool releases contents and removes the grave; queued repair cannot recreate it', async () => {
  const { world, entityHitBlockSignal, scriptEventReceiveSignal } = createGraveModule();
  const dim = world.getDimension('minecraft:overworld');
  const block = dim.getBlock({ x: 7, y: 64, z: 7 }); block.typeId = 'effect99:stone_grave';
  const grave = dim.spawnEntity('entity:grave_inventory', block.location); grave.addTag('dig-owner');
  grave.inventory.setItem(0, new MockItemStack('minecraft:diamond', 3));
  const owner = new MockEntity({ typeId: 'minecraft:player', id: 'dig-owner', dimension: dim });
  owner.inventory.setItem(0, new MockItemStack('minecraft:iron_pickaxe'));
  owner.location={...block.location};
  await entityHitBlockSignal.fire({ damagingEntity: owner, hitBlock: block });
  assert.equal(block.typeId, 'minecraft:air');
  assert.deepEqual(grave.triggeredEvents, []);
  assert.equal(grave.removed,true);
  assert.equal(owner.inventory.getItem(0).typeId, 'minecraft:iron_pickaxe');
  await scriptEventReceiveSignal.fire({ id: 'grave:model', sourceEntity: grave });
  await scriptEventReceiveSignal.fire({ id: 'grave:immovable', sourceEntity: grave });
  assert.equal(block.typeId, 'minecraft:air'); assert.deepEqual(grave.commands, []);
  assert.equal(grave.teleportCalls.length, 0);
});

test('before-break owner retrieval waits until outside restricted execution and rechecks ownership', async () => {
  const { world, system, playerBreakBlockSignal } = createGraveModule();
  const dim = world.getDimension('minecraft:overworld');
  const block = dim.getBlock({ x: 8, y: 64, z: 8 }); block.typeId = 'effect99:wooden_grave';
  const grave = dim.spawnEntity('entity:grave_inventory', block.location); grave.addTag('owner');
  const owner = new MockEntity({ typeId: 'minecraft:player', id: 'owner', dimension: dim });
  owner.location={...block.location};
  const event = { player: owner, block, cancel: false };
  await playerBreakBlockSignal.fire(event);
  assert.equal(event.cancel, true); assert.equal(block.typeId, 'effect99:wooden_grave');
  assert.deepEqual(grave.triggeredEvents, []);
  await system.flush(); assert.equal(block.typeId, 'minecraft:air');
  assert.deepEqual(grave.triggeredEvents, []);
  assert.equal(grave.removed,true);

  block.typeId = 'effect99:wooden_grave'; grave.tags.clear(); grave.addTag('owner');
  grave.dynamicProperties.delete('economy:retrieving'); grave.triggeredEvents = [];
  await playerBreakBlockSignal.fire({ player: owner, block, cancel: false });
  grave.tags.clear(); grave.addTag('another-owner');
  await system.flush(); assert.equal(block.typeId, 'effect99:wooden_grave');
  assert.deepEqual(grave.triggeredEvents, []);
});

test('trusted arena admission preserves XP at the grave producer and restores home only after entrance respawn', async()=>{
  const {world,scriptEventReceiveSignal,entityDieSignal}=createGraveModule();
  const dim=world.getDimension('minecraft:overworld');world.gameRules.keepInventory=true;
  const player=new MockEntity({typeId:'minecraft:player',id:'arena-fighter',dimension:dim,location:{x:10,y:64,z:10}});
  let spawn={x:100,y:70,z:100,dimension:dim};
  player.getSpawnPoint=()=>spawn;player.setSpawnPoint=value=>{spawn=value;};
  player.levels=17;player.inventory.setItem(0,new MockItemStack('minecraft:diamond',3));world.players=[player];
  const packet={version:1,action:'ARM',playerId:player.id,matchId:'arena_native_death',requestId:'checkpoint1',
    entrance:{dimension:dim.id,x:5.5,y:64,z:5.5}};
  await scriptEventReceiveSignal.fire({id:'economy:arena_respawn',sourceType:'Entity',sourceEntity:player,message:JSON.stringify(packet)});
  assert.equal(spawn.x,100,'Untrusted entity cannot change the spawn');
  await scriptEventReceiveSignal.fire({id:'economy:arena_respawn',sourceType:'Server',message:JSON.stringify(packet)});
  assert.equal(spawn.x,5);assert.ok(dim.commands.some(value=>value.includes('economy:arena_respawn_ack')&&value.includes('"ready":true')));
  await scriptEventReceiveSignal.fire({id:'economy:arena_respawn',sourceType:'Server',message:JSON.stringify({...packet,action:'ACTIVATE',requestId:'activate1'})});
  await entityDieSignal.fire({deadEntity:player});
  assert.equal(player.levels,17);assert.equal(dim.entities.some(value=>value.typeId==='minecraft:xp_orb'),false);
  const grave=dim.entities.find(value=>value.typeId==='entity:grave_inventory');
  assert.equal(grave.inventory.getItem(0).typeId,'minecraft:diamond');assert.equal(grave.inventory.getItem(0).amount,3);
  assert.equal(spawn.x,5,'Death retains the pending entrance spawn');
  await world.afterEvents.playerSpawn.fire({player,initialSpawn:false});
  assert.equal(spawn.x,100);assert.equal(player.location.x,5.5);assert.equal(player.levels,17);
});

test('a dense grave cluster exhausts 80 unique neighbors and skips unloaded or occupied cells',()=>{
  const {context}=createGraveModule(),seen=new Set();
  const dimension={id:'minecraft:overworld',getBlock(p){
    const key=JSON.stringify(p);assert.ok(!seen.has(key));seen.add(key);
    if(seen.size===1)return undefined;
    if(seen.size===2)throw Error('unloaded');
    return {typeId:'minecraft:air'};
  },getEntitiesAtBlockLocation:()=>[{typeId:'entity:grave_inventory'}]};
  const origin={x:0,y:64,z:0};
  assert.equal(context.nearbyGraveSpace(dimension,origin),undefined);
  assert.equal(seen.size,80);seen.clear();
  dimension.getEntitiesAtBlockLocation=()=>[];
  assert.ok(context.nearbyGraveSpace(dimension,origin));assert.equal(seen.size,3);
});

test('a lava death cools nearby source and flowing lava and preserves ordinary blocks',async()=>{
  const {world,entityDieSignal}=createGraveModule(),dim=world.getDimension('minecraft:overworld');
  const owner=new MockEntity({typeId:'minecraft:player',id:'lava-owner',dimension:dim,location:{x:8,y:64,z:8}});
  owner.inventory.setItem(0,new MockItemStack('minecraft:diamond',1));
  for(const [x,type] of [[7,'minecraft:flowing_lava'],[8,'minecraft:flowing_lava'],[9,'minecraft:lava']])
    dim.setBlockType({x,y:64,z:8},type);
  dim.setBlockType({x:7,y:64,z:7},'minecraft:stone');
  await entityDieSignal.fire({deadEntity:owner});
  assert.equal(dim.getBlock({x:7,y:64,z:8}).typeId,'minecraft:magma');
  assert.equal(dim.getBlock({x:9,y:64,z:8}).typeId,'minecraft:magma');
  assert.equal(dim.getBlock({x:7,y:64,z:7}).typeId,'minecraft:stone');
  assert.ok(dim.entities.some(e=>e.typeId==='entity:grave_inventory'));
});

test('a player who disconnected in the same tick as spawning is skipped without reading the entity', async () => {
  const { world } = createGraveModule();
  const gone = new Proxy({}, { get: (_, key) => {
    if (key === 'isValid') return false; if (key === 'then') return undefined;
    throw new Error("InvalidEntityError: Failed to get property '" + String(key) + "'");
  } });
  for (const initialSpawn of [true, false]) await world.afterEvents.playerSpawn.fire({ player: gone, initialSpawn });
});
