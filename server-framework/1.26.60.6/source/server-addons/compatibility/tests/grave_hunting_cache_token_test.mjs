import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createGraveBankModule, MockEntity, MockItemStack } from './bank_test_helpers/bank_harness.mjs';

const portCode = fs.readFileSync(new URL('../vendor/grave/scripts/combat-log-port.js', import.meta.url), 'utf8');
const { createCombatLogPort } = await import(`data:text/javascript;base64,${Buffer.from(portCode).toString('base64')}`);

// Economy's protected team token: exact type, one item, inventory-locked, kept on death, with its saved cache id.
function token({ lock = 'inventory', keep = true, id = 'competition:cache:2026-11-08:team_1', typeId = 'economy:hunting_cache' } = {}) {
  const item = new MockItemStack(typeId, 1);
  item.lockMode = lock; item.keepOnDeath = keep;
  item.getDynamicProperty = key => key === 'economy:cache_id' && id !== null ? id : undefined;
  item.getDynamicPropertyIds = () => id === null ? [] : ['economy:cache_id'];
  item.getCanDestroy = () => []; item.getCanPlaceOn = () => []; item.getTags = () => []; item.getComponent = () => undefined;
  return item;
}

test('death keeps only the exact protected Hunting Cache token with the player; other items and lookalikes go to the grave', async () => {
  const mod = createGraveBankModule();
  const dimension = mod.world.getDimension('minecraft:overworld');
  const player = new MockEntity({ typeId: 'minecraft:player', id: 'cache-holder', name: 'Holder', location: { x: 300.5, y: 64, z: 300.5 }, dimension });
  player.levels = 0;
  const protectedToken = token(), unlocked = token({ lock: 'none', keep: false }), noId = token({ id: null }), notKept = token({ keep: false });
  player.inventory.setItem(0, protectedToken);
  player.inventory.setItem(1, unlocked);
  player.inventory.setItem(2, noId);
  player.inventory.setItem(3, notKept);
  player.inventory.setItem(4, new MockItemStack('minecraft:golden_apple', 3));
  await mod.entityDieSignal.fire({ deadEntity: player });
  const graves = dimension.entities.filter(e => e.typeId === 'entity:grave_inventory');
  assert.equal(graves.length, 1);
  assert.equal(player.inventory.getItem(0), protectedToken, 'protected token stays in its slot');
  for (const slot of [2, 3, 4]) assert.equal(player.inventory.getItem(slot), undefined, `slot ${slot} left the player`);
  assert.equal(player.inventory.getItem(1), undefined, 'Grave does not mint a key outside Economy issuance');
  assert.equal(graves[0].inventory.getItem(1), unlocked);
  assert.equal(graves[0].inventory.getItem(2), noId);
  assert.equal(graves[0].inventory.getItem(3), notKept);
  assert.equal(graves[0].inventory.getItem(4)?.typeId, 'minecraft:golden_apple');
  assert.equal(graves[0].inventory.getItem(0), undefined);
});

test('combat-log custody excludes the protected token so it neither enters the grave nor blocks custody verification', () => {
  const inventory = new Map(), graveItems = new Map();
  const player = { getComponent: id => id === 'inventory' ? { container: { size: 36, getItem: i => inventory.get(i) } } : { getEquipment: () => undefined } };
  const grave = { getComponent: () => ({ container: { size: 54, getItem: i => graveItems.get(i) } }) };
  const kept = item => item.typeId === 'effect99:key' || (item.typeId === 'economy:hunting_cache' && item.lockMode === 'inventory' && item.keepOnDeath === true && typeof item.getDynamicProperty('economy:cache_id') === 'string');
  const port = createCombatLogPort({ getDimension: () => ({}) }, { read: () => undefined }, () => false, ['head'], new Set(['effect99:key']), kept);
  inventory.set(0, token()); inventory.set(1, token({ lock: 'none', keep: false }));
  const expected = port.captureCustody(player);
  assert.deepEqual(expected.map(row => row.slot), [1]);
  graveItems.set(1, inventory.get(1)); inventory.delete(1);
  assert.equal(port.verifyCustody(player, grave, expected), true, 'the kept token in the player inventory does not block verification');
  // Without the predicate the port keeps its original type-only behaviour.
  const legacy = createCombatLogPort({ getDimension: () => ({}) }, { read: () => undefined }, () => false, ['head'], new Set(['effect99:key']));
  assert.deepEqual(legacy.captureCustody(player).map(row => row.slot), [0]);
});

test('Grave source applies the token exception through one predicate in both death and combat-log paths', () => {
  const source = fs.readFileSync(new URL('../vendor/grave/scripts/grave.js', import.meta.url), 'utf8');
  assert.match(source, /function staysWithPlayer\(item\)/);
  assert.match(source, /createCombatLogPort\(world,arenaRespawns,insideBank,equipmentSlots,portableItems,staysWithPlayer\)/);
  assert.equal((source.match(/if \(staysWithPlayer\(item\)\)/g) ?? []).length, 2);
  assert.doesNotMatch(source, /const portableItems = new Set\([^)]*hunting_cache/, 'the token is not added to the auto-lock list');
});
