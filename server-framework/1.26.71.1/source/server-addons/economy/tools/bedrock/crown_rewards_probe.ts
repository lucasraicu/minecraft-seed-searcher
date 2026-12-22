/** Disposable-server entry point only. Never imported by the gameplay pack.
 * Bundle this with @minecraft/server external, then use an isolated BDS fixture.
 * Creates detached ItemStacks; it does not grant items or touch world/player state.
 */
import { system } from '@minecraft/server';
import { CROWN_LOTS } from '../../src/core/auction_calendar.js';
import { MinecraftCrownItemFactory, prepareMinecraftCrownReward } from '../../src/runtime/crown_items.js';

system.run(() => {
  const factory = new MinecraftCrownItemFactory();
  const cases = CROWN_LOTS.map(lot => {
    try {
      const reward = prepareMinecraftCrownReward(lot.day);
      return { day: lot.day, passed: true, stacks: reward.map(item => factory.inspect(item)) };
    } catch (error) {
      return { day: lot.day, passed: false, error: String(error) };
    }
  });
  console.warn('[ECONOMY_RECEIPT]' + JSON.stringify({
    probe: 'crown-reward-preparation-v1', cases, passed: cases.length === 24 && cases.every(result => result.passed),
    detached_items_only: true, inventory_delivery_qualified: false, client_rendering_qualified: false,
  }));
});
