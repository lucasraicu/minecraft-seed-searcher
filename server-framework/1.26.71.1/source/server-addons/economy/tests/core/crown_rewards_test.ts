import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CROWN_LOTS } from '../../src/core/auction_calendar.js';
import { CrownItemFactory, CrownItemObservation, prepareCrownReward } from '../../src/core/crown_rewards.js';

function factory(): CrownItemFactory<CrownItemObservation> {
  return {
    create: spec => ({ typeId: spec.typeId, amount: spec.amount, damage: 0,
      enchantments: { ...spec.enchantments }, potion: spec.potion, unexpectedMetadata: false }),
    packBundle: items => ({ typeId: 'minecraft:bundle', amount: 1, damage: 0,
      enchantments: {}, unexpectedMetadata: false, contents: [...items].reverse() }),
    inspect: item => item,
  };
}

describe('Crown reward preparation', () => {
  it('verifies all 24 lots, preserving physical bundles and separate potions', () => {
    for (const lot of CROWN_LOTS) {
      const result = prepareCrownReward(lot.day, factory());
      assert.equal(result.length, lot.delivery === 'BUNDLE' ? 1 : lot.items.length);
    }
    const curing = prepareCrownReward(14, factory());
    assert.equal(curing.length, 3);
    assert.deepEqual(curing.slice(1).map(item => item.potion), ['weakness', 'weakness']);
  });
  it('prepares the Ender Cache as 32 pearls without oversized native stacks', () => {
    const f = factory(), create = f.create;
    f.create = spec => {
      if (spec.typeId === 'minecraft:ender_pearl') {
        assert.ok(spec.amount >= 1 && spec.amount <= 16, 'Pearl stacks must respect their native limit');
      }
      return create(spec);
    };
    const reward = prepareCrownReward(12, f);
    assert.equal(reward.length, 2);
    assert.ok(reward.every(item => item.typeId === 'minecraft:ender_pearl'));
    assert.equal(reward.reduce((sum, item) => sum + item.amount, 0), 32);
  });
  it('rejects damaged equipment, extra enchantments and unverified potion effects', () => {
    for (const corrupt of [
      (item: CrownItemObservation) => { item.damage = 1; },
      (item: CrownItemObservation) => { item.enchantments = { ...item.enchantments, fortune: 3 }; },
      (item: CrownItemObservation) => { item.unexpectedMetadata = true; },
    ]) {
      const f = factory(), create = f.create;
      f.create = spec => { const result = create(spec); corrupt(result); return result; };
      assert.throws(() => prepareCrownReward(1, f));
    }
    const f = factory(), create = f.create;
    f.create = spec => { const result = create(spec); delete result.potion; return result; };
    assert.throws(() => prepareCrownReward(14, f));
  });
  it('rejects truncated, substituted and opaque bundles before delivery', () => {
    for (const corrupt of [
      (bundle: CrownItemObservation) => { bundle.contents = bundle.contents!.slice(1); },
      (bundle: CrownItemObservation) => { bundle.contents![0].amount -= 1; },
      (bundle: CrownItemObservation) => { delete bundle.contents; },
    ]) {
      const f = factory(), pack = f.packBundle;
      f.packBundle = items => { const result = pack(items); corrupt(result); return result; };
      assert.throws(() => prepareCrownReward(6, f));
    }
  });
  it('does not downgrade unsupported bundle creation or accept invalid days', () => {
    const f = factory();
    f.packBundle = () => { throw new Error('Native bundle inventory unavailable'); };
    assert.throws(() => prepareCrownReward(6, f), /unavailable/);
    for (const day of [0, 25, 1.5, NaN]) assert.throws(() => prepareCrownReward(day, factory()));
  });
});
