// Stacked HUD (device findings, December 5): grave directions go to Economy's shared HUD
// writer while it announces itself, clear at once when the Grave Key is deselected, and
// fall back to the shared action-bar client when Economy is absent.
import { hudClientPrelude } from './helpers/hud_client_inline.mjs';
import { installGraveRecovery } from './grave_recovery_vm.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../vendor/grave/scripts/grave.js', import.meta.url), 'utf8').replace(/^import .*$/gm, '');

function fixture() {
  const handlers = {}, intervals = [], sent = [];
  const signal = name => ({ subscribe(fn) { (handlers[name] ??= []).push(fn); } });
  const dimension = { id: 'minecraft:overworld', getBlock: p => ({ typeId: 'minecraft:air', location: p }), getEntities: () => [],
    getEntitiesAtBlockLocation: () => [], runCommand() {}, setBlockType() {}, spawnParticle() {} };
  const world = {
    beforeEvents: { playerBreakBlock: signal('break'), worldInitialize: signal('init') },
    afterEvents: { playerSpawn: signal('spawn'), itemStartUseOn: signal('use'), entityHitBlock: signal('hit'), entityDie: signal('die'),
      worldInitialize: signal('ready'), playerHotbarSelectedSlotChange: signal('hotbar'), playerInventoryItemChange: signal('inventory'), playerLeave: signal('leave') },
    getAllPlayers: () => [player], getDimension: () => dimension,
    getDynamicPropertyIds: () => [], getDynamicProperty: () => undefined, setDynamicProperty() {}, playSound() {},
  };
  const system = { currentTick: 0, runInterval(fn, ticks) { intervals.push({ fn, ticks }); }, afterEvents: { scriptEventReceive: signal('script') },
    sendScriptEvent(id, message) { sent.push({ id, message: JSON.parse(message) }); } };
  const context = vm.createContext({ world, system, console, ScriptEventSource: { Server: "Server" }, MolangVariableMap: class {},
    EquipmentSlot: { Head: 'head', Chest: 'chest', Legs: 'legs', Feet: 'feet', Offhand: 'offhand' },
    ItemLockMode: { inventory: 'inventory', none: 'none', slot: 'slot' } });
  installGraveRecovery(context);
  vm.runInContext(hudClientPrelude() + source, context);
  const bar = [];
  const key = { typeId: 'effect99:key', getLore: () => [], lockMode: 'inventory', keepOnDeath: true, amount: 1 };
  const player = { id: 'owner', typeId: 'minecraft:player', location: { x: 0, y: 64, z: 0 }, dimension, selectedSlotIndex: 0, selectedItem: key,
    getComponent: c => c === 'inventory' ? { container: { size: 36, getItem: s => s === player.selectedSlotIndex ? player.selectedItem : undefined, setItem() {} } }
      : c === 'equippable' ? { getEquipmentSlot: () => ({ getItem: () => undefined }), setEquipment() {} } : undefined,
    sendMessage() {}, onScreenDisplay: { setActionBar(text) { bar.push(text); } } };
  const everySecond = intervals.find(i => i.ticks === 20 && /clearGraveDirections/.test(String(i.fn))).fn;
  const ready = () => handlers.script.forEach(fn => fn({ id: 'economy:hud_stack_ready', message: '1', sourceType: 'Server' }));
  const select = item => { player.selectedItem = item; handlers.hotbar.forEach(fn => fn({ player, itemStack: item, previousSlotSelected: 0, newSlotSelected: 1 })); };
  const directions = () => sent.filter(s => s.id === 'economy:hud_direction').map(s => s.message);
  const replace = item => {
    const beforeItemStack = player.selectedItem;
    player.selectedItem = item;
    handlers.inventory.forEach(fn => fn({player, inventoryType: 'Hotbar', slot: player.selectedSlotIndex, beforeItemStack, itemStack: item}));
  };
  return { system, player, key, bar, sent, everySecond, ready, select, replace, directions };
}

test('with the stacked HUD running, grave directions go to Economy as a row and never take the bar', () => {
  const f = fixture();
  f.ready();
  f.everySecond();
  assert.deepEqual(f.bar, [], 'no direct action-bar write');
  assert.deepEqual(f.directions().map(m => [m.source, m.ticks, m.text]), [['grave', 30, '§aNo unclaimed graves recorded.\n§7Your grave card is ready.']]);
  f.select({ typeId: 'economy:rules_guide' });
  assert.deepEqual(f.directions().at(-1), { player: 'owner', source: 'grave', clear: true }, 'switching away clears at once');
  f.everySecond();
  assert.equal(f.directions().length, 2, 'nothing further while another item is selected');
  f.select(f.key);
  assert.equal(f.directions().at(-1).text.includes('No unclaimed graves'), true, 'selecting the key shows directions at once');
});

test('without Economy (or after its announcements stop), directions use the shared client and clear only their own write', () => {
  const f = fixture();
  f.everySecond();
  assert.equal(f.bar.length, 1);
  assert.equal(f.directions().length, 0);
  f.select({ typeId: 'economy:bank_card' });
  assert.equal(f.bar.at(-1), '', 'the old coordinates do not linger above another tooltip');
  f.ready();
  f.system.currentTick = 301;
  f.select(f.key);
  assert.equal(f.directions().length, 0, 'a stale announcement falls back to the direct write');
  assert.match(f.bar.at(-1), /No unclaimed graves/);
});

test('placing or removing the Grave Key in the selected slot refreshes or clears without a slot change', () => {
  const f = fixture();
  f.ready();
  for (const typeId of ['economy:bank_card', 'ba:advancements_book', 'economy:rules_guide']) {
    f.select(f.key);
    f.replace({typeId});
    assert.equal(f.directions().at(-1).clear, true);
    f.replace(f.key);
    assert.match(f.directions().at(-1).text, /No unclaimed graves/);
  }
});
