import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareMinecraftCrownReward, MinecraftCrownItemFactory } from '../../src/runtime/crown_items.js';
import { faults, reset } from './mock_crown_minecraft.js';

test('native adapter prepares all24 lots with exact enchantments and retained physical bundles', () => {
  reset();
  for (let day = 1; day <= 24; day++) assert.ok(prepareMinecraftCrownReward(day).length > 0);
  const f = new MinecraftCrownItemFactory();
  const sword = f.inspect(prepareMinecraftCrownReward(24)[0]);
  assert.deepEqual(sword.enchantments, { sharpness: 5, looting: 3, unbreaking: 3, mending: 1 });
  assert.equal(sword.damage, 0);
  const bundle = f.inspect(prepareMinecraftCrownReward(6)[0]);
  assert.equal(bundle.typeId, 'minecraft:bundle');
  assert.equal(bundle.contents!.reduce((sum, item) => sum + item.amount, 0), 64);
});
test('native adapter fails closed on opaque, truncated or nonpersistent bundle components', () => {
  for (const key of ['opaqueBundle', 'truncateBundle', 'loseContentsOnClone'] as const) {
    reset(); faults[key] = true;
    assert.throws(() => prepareMinecraftCrownReward(6));
  }
  reset();
});
test('native adapter distinguishes standard weakness from a substituted or extended potion', () => {
  reset(); const f = new MinecraftCrownItemFactory();
  assert.equal(f.inspect(prepareMinecraftCrownReward(14)[1]).potion, 'weakness');
  for (const key of ['wrongPotion', 'extendedPotion'] as const) {
    reset(); faults[key] = true;
    assert.throws(() => prepareMinecraftCrownReward(14));
  }
  reset();
});
test('incompatible enchantments stop preparation without a fallback reward', () => {
  reset(); faults.rejectEnchantment = true;
  assert.throws(() => prepareMinecraftCrownReward(1), /Incompatible/);
  reset();
});
