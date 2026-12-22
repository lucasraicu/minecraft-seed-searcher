import { hudClientPrelude } from './helpers/hud_client_inline.mjs';
import {installGraveRecovery} from './grave_recovery_vm.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../vendor/grave/scripts/grave.js', import.meta.url), 'utf8')
  .replace(/^import .*$/gm, '');

function fixture(saved = new Map()) {
  const handlers = {};
  const signal = name => ({ subscribe(fn) { (handlers[name] ??= []).push(fn); } });
  const dimensions = new Map();
  const key = p => `${Math.floor(p.x)},${Math.floor(p.y)},${Math.floor(p.z)}`;
  for (const id of ['minecraft:overworld', 'minecraft:nether', 'minecraft:the_end']) {
    const blocks = new Map(), entities = [], commands = [];
    dimensions.set(id, { id, blocks, entities, commands, unloaded: false,
      getBlock(p) {
        if (this.unloaded) throw new Error('Chunk unloaded');
        return blocks.get(key(p)) ?? { typeId: 'minecraft:air', location: { x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) }, dimension: this };
      },
      getEntities({ type, tags }) { return entities.filter(e => e.typeId === type && tags.every(t => e.hasTag(t))); },
      getEntitiesAtBlockLocation(loc) {
        const targetKey = key(loc);
        return entities.filter(e => key(e.location) === targetKey);
      },
      runCommand(cmd) {
        this.commands.push(cmd);
      },
      setBlockType(p, typeId) {
        blocks.set(key(p), { typeId, location: { x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) }, dimension: this });
      },
      spawnParticle() {},
    });
  }
  const sounds = [];
  const world = {
    beforeEvents: { playerBreakBlock: signal('break'), worldInitialize: signal('init') },
    afterEvents: { playerSpawn: signal('spawn'), itemStartUseOn: signal('use'), entityHitBlock: signal('hit'), entityDie: signal('die'), worldInitialize: signal('ready') },
    getAllPlayers: () => [], getDimension: id => dimensions.get(id),
    getDynamicPropertyIds: () => [...saved.keys()], getDynamicProperty: k => saved.get(k),
    setDynamicProperty: (k, v) => v === undefined ? saved.delete(k) : saved.set(k, v),
    playSound(id, loc, opts) { sounds.push({ id, loc, opts }); },
  };
  const context = vm.createContext({
    world,
    system: { runInterval() {}, afterEvents: { scriptEventReceive: signal('script') } },
    EquipmentSlot: { Head: 'head', Chest: 'chest', Legs: 'legs', Feet: 'feet', Offhand: 'offhand' },
    ItemLockMode: { inventory: 'inventory', none: 'none', slot: 'slot' },
    MolangVariableMap: class {},
    console,
  });
  installGraveRecovery(context);
  vm.runInContext(hudClientPrelude() + source, context);
  const player = {
    id: 'owner',
    typeId: 'minecraft:player',
    location: { x: 0, y: 64, z: 0 },
    dimension: dimensions.get('minecraft:overworld'),
    selectedSlotIndex: 0,
    selectedItem: undefined,
    getComponent(comp) {
      if (comp === 'inventory') {
        return {
          container: {
            size: 36,
            getItem: (slot) => (slot === player.selectedSlotIndex ? player.selectedItem : undefined),
            setItem: (slot, item) => { if (slot === player.selectedSlotIndex) player.selectedItem = item; },
          },
        };
      }
      return null;
    },
    sendMessage() {},
    onScreenDisplay: {
      actionBar: '',
      setActionBar(text) { this.actionBar = text; },
    },
  };
  const item = { getLore: () => [] };
  function grave(id, x, dimension = 'minecraft:overworld', owner = player.id, y = 64, z = 0) {
    const dim = dimensions.get(dimension), location = { x, y, z }, properties = new Map();
    const entity = {
      id,
      typeId: 'entity:grave_inventory',
      dimension: dim,
      location,
      hasTag: tag => tag === owner,
      getDynamicProperty: k => properties.get(k),
      setDynamicProperty: (k, v) => properties.set(k, v),
      triggerEvent: () => {},
      getComponent: () => ({container:{size:42,getItem:()=>undefined,transferItem(){}}}),
      remove:()=>{dim.entities=dim.entities.filter(value=>value!==entity);},
    };
    dim.entities.push(entity);
    dim.blocks.set(key(location), { typeId: 'effect99:grave', location, dimension: dim });
    return entity;
  }
  return { context, player, item, grave, saved, dimensions, sounds,
    message: (card = item) => context.graveCardMessage(player, card) };
}

test('grave card has a clear idle message with no death history', () => {
  const f = fixture();
  assert.match(f.message(), /No unclaimed graves recorded/);
  assert.doesNotMatch(f.message(), /Latest death/);
});

test('cleared legacy coordinates stop displaying death navigation', () => {
  const f = fixture();
  const card = { getLore: () => ['§r§9Place of death: §c12, 64, -8', '§r§8minecraft:overworld'] };
  assert.match(f.message(card), /No unclaimed graves recorded/);
  f.player.dimension.unloaded = true;
  assert.match(f.message(card), /No unclaimed graves recorded/);
  assert.doesNotMatch(f.message(card), /not loaded/);
});

test('cleared legacy navigation survives reload and dimension unload', () => {
  const f = fixture();
  const card = { getLore: () => ['§r§9Place of death: §c12, 64, -8', '§r§8minecraft:overworld'] };
  assert.match(f.message(card), /No unclaimed graves recorded/);
  const reloaded = fixture(f.saved);
  reloaded.dimensions.get('minecraft:overworld').unloaded = true;
  assert.match(reloaded.message(card), /No unclaimed graves recorded/);
  assert.doesNotMatch(reloaded.message(card), /not loaded/);
});

test('grave retrieval persists cleared legacy coordinate across reload and unload', async () => {
  const f = fixture();
  const grave = f.grave('active-grave', 12);
  const block = f.dimensions.get('minecraft:overworld').blocks.get('12,64,0');
  block.permutation = { getState: name => (name === 'block:destructible' ? 1 : undefined) };
  const card = { typeId: 'effect99:key', getLore: () => ['§r§9Place of death: §c12, 64, 0', '§r§8minecraft:overworld'] };
  f.player.selectedItem = card;
  f.player.location={...block.location};
  await f.context.breakGrave(f.player, block);
  assert.equal(f.context.isLegacyCleared(f.player.id, 'minecraft:overworld', 12, 64, 0), true);
  const reloaded = fixture(f.saved);
  reloaded.dimensions.get('minecraft:overworld').unloaded = true;
  assert.match(reloaded.message(card), /No unclaimed graves recorded/);
  assert.doesNotMatch(reloaded.message(card), /not loaded/);
});

test('unknown unloaded legacy targets display not loaded message', () => {
  const f = fixture();
  f.player.dimension.unloaded = true;
  const card = { getLore: () => ['§r§9Place of death: §c44, 64, 44', '§r§8minecraft:overworld'] };
  assert.match(f.message(card), /Grave location is not loaded/);
  assert.doesNotMatch(f.message(card), /No unclaimed/);
});

test('cleared legacy coordinates do not clear other owners navigation', () => {
  const f = fixture();
  const card = { getLore: () => ['§r§9Place of death: §c12, 64, -8', '§r§8minecraft:overworld'] };
  assert.match(f.message(card), /No unclaimed graves recorded/);
  const otherPlayer = { id: 'other-owner', location: { x: 0, y: 64, z: 0 }, dimension: f.dimensions.get('minecraft:overworld') };
  f.dimensions.get('minecraft:overworld').unloaded = true;
  assert.match(f.context.graveCardMessage(otherPlayer, card), /not loaded/);
});

test('multiple graves: active newer grave takes precedence over legacy fallback', () => {
  const f = fixture();
  const activeGrave = f.grave('active-newer', 50);
  f.context.rememberGrave(activeGrave, f.player.id);
  const card = { getLore: () => ['§r§9Place of death: §c12, 64, -8', '§r§8minecraft:overworld'] };
  assert.match(f.message(card), /Unclaimed grave:.*50/);
  f.context.forgetGrave(activeGrave.id);
  activeGrave.dimension.entities.length = 0;
  activeGrave.dimension.blocks.set('50,64,0', { typeId: 'minecraft:air' });
  assert.match(f.message(card), /No unclaimed graves recorded/);
});

test('new death at reused coordinates unmarks cleared legacy and restores navigation', () => {
  const f = fixture();
  const card = { getLore: () => ['§r§9Place of death: §c12, 64, -8', '§r§8minecraft:overworld'] };
  assert.match(f.message(card), /No unclaimed graves recorded/);
  assert.equal(f.context.isLegacyCleared(f.player.id, 'minecraft:overworld', 12, 64, -8), true);
  const reusedGrave = f.grave('reused-grave', 12, 'minecraft:overworld', f.player.id, 64, -8);
  f.context.rememberGrave(reusedGrave, f.player.id);
  assert.equal(f.context.isLegacyCleared(f.player.id, 'minecraft:overworld', 12, 64, -8), false);
  assert.match(f.message(card), /Unclaimed grave:.*12/);
});

test('bounded cleared legacy records cap at maximum capacity', () => {
  const f = fixture();
  for (let i = 0; i < 40; i++) {
    f.context.markLegacyCleared(f.player.id, 'minecraft:overworld', i * 10, 64, 0);
  }
  const records = f.context.clearedLegacyRecords().get(f.player.id);
  assert.equal(records.length, 32);
  assert.equal(f.context.isLegacyCleared(f.player.id, 'minecraft:overworld', 0, 64, 0), false);
  assert.equal(f.context.isLegacyCleared(f.player.id, 'minecraft:overworld', 390, 64, 0), true);
});

test('recorded graves in unloaded dimensions remain active across a reload', () => {
  const f = fixture();
  const grave = f.grave('nether-grave', 80, 'minecraft:nether');
  f.context.rememberGrave(grave, f.player.id);
  const reloaded = fixture(f.saved);
  reloaded.dimensions.get('minecraft:nether').unloaded = true;
  assert.match(reloaded.message(), /Unclaimed grave:.*80.*nether/);
  assert.doesNotMatch(reloaded.message(), /No unclaimed/);
});

test('clearing one grave keeps an older grave available, then becomes idle after the last', () => {
  const f = fixture();
  const first = f.grave('first', 12), second = f.grave('second', 30);
  f.context.rememberGrave(first, f.player.id); f.context.rememberGrave(second, f.player.id);
  f.context.forgetGrave(second.id);
  second.dimension.entities.splice(second.dimension.entities.indexOf(second), 1);
  second.dimension.blocks.set('30,64,0', { typeId: 'minecraft:air' });
  assert.match(f.message(), /Unclaimed grave:.*12/);
  f.context.forgetGrave(first.id);
  first.dimension.entities.length = 0;
  first.dimension.blocks.set('12,64,0', { typeId: 'minecraft:air' });
  assert.match(f.message(), /No unclaimed graves recorded/);
});

test('another player\'s graves do not change your card status', () => {
  const f = fixture(); f.grave('other-grave', 60, 'minecraft:overworld', 'someone-else');
  assert.match(f.message(), /No unclaimed graves recorded/);
});

test('the grave transfer retains every access item while ordinary loot remains unprotected', () => {
  const f = fixture();
  for (const typeId of ['effect99:key', 'ba:advancements_book', 'economy:bank_card']) {
    const item = { typeId, lockMode: 'none', keepOnDeath: false };
    assert.equal(f.context.protectGraveKey(item), true);
    assert.equal(item.lockMode, 'inventory'); assert.equal(item.keepOnDeath, true);
  }
  assert.equal(f.context.protectGraveKey({ typeId: 'minecraft:diamond' }), false);
});

test('API1.13 HUD notice dispatches scriptevent command via dimension and sets action bar', () => {
  const f = fixture();
  const overworld = f.dimensions.get('minecraft:overworld');
  f.context.showHudNotice(f.player, 'Notice text');
  assert.equal(f.player.onScreenDisplay.actionBar, 'Notice text');
  assert.ok(overworld.commands.some(cmd => cmd.startsWith('scriptevent economy:hud_notice ') && JSON.parse(cmd.slice('scriptevent economy:hud_notice '.length)).player === f.player.id));
});

test('HUD notice preserves action bar display when dimension.runCommand fails', () => {
  const f = fixture();
  const overworld = f.dimensions.get('minecraft:overworld');
  overworld.runCommand = () => { throw new Error('Command execution disabled'); };
  f.context.showHudNotice(f.player, 'Fallback notice text');
  assert.equal(f.player.onScreenDisplay.actionBar, 'Fallback notice text');
});
