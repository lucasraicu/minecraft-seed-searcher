import { ItemStack, EnchantmentTypes, Potions,
  type ItemDurabilityComponent, type ItemEnchantableComponent,
  type ItemInventoryComponent, type ItemPotionComponent } from '@minecraft/server';
import type { CrownItem } from '../core/auction_calendar.js';
import { prepareCrownReward, type CrownItemFactory, type CrownItemObservation } from '../core/crown_rewards.js';

const unprefixed = (id: string): string => id.replace(/^minecraft:/, '');

function resolveWeaknessSplashPotion(): ItemStack {
  try {
    const effect = (Potions as any).getEffectType?.('minecraft:weakness') ?? (Potions as any).getEffectType?.('weakness');
    if (effect) {
      try { return Potions.resolve(effect, 'ThrownSplash'); }
      catch { return Potions.resolve(effect, 'splash' as any); }
    }
  } catch {}
  try {
    return Potions.resolve('minecraft:weakness' as any, 'ThrownSplash');
  } catch {
    return Potions.resolve('weakness' as any, 'splash' as any);
  }
}

/** Builds detached stacks only. Inventory delivery belongs to the durable claim gateway. */
export class MinecraftCrownItemFactory implements CrownItemFactory<ItemStack> {
  create(spec: CrownItem): ItemStack {
    const stack = spec.potion ? resolveWeaknessSplashPotion() : new ItemStack(spec.typeId, spec.amount);
    stack.amount = spec.amount;
    if (spec.enchantments) {
      const component = stack.getComponent('minecraft:enchantable') as ItemEnchantableComponent | undefined;
      if (!component) throw new Error(`Enchantments unavailable for ${spec.typeId}`);
      for (const [id, level] of Object.entries(spec.enchantments)) {
        const type = EnchantmentTypes.get(id);
        if (!type) throw new Error(`Enchantment unavailable: ${id}`);
        component.addEnchantment({ type, level });
      }
    }
    return stack;
  }

  packBundle(items: readonly ItemStack[]): ItemStack {
    const bundle = new ItemStack('minecraft:bundle', 1);
    const inventory = bundle.getComponent('minecraft:inventory') as ItemInventoryComponent | undefined;
    if (!inventory?.container) throw new Error('This server cannot prepare a verified physical bundle. Your reward stays unclaimed.');
    for (const item of items) {
      if (inventory.container.addItem(item.clone())) throw new Error('Crown bundle rejected part of its contents');
    }
    // Verify after cloning too: a component may expose transient contents that are
    // not actually retained by the detached ItemStack returned to the caller.
    return bundle.clone();
  }

  inspect(stack: ItemStack): CrownItemObservation {
    return this.observe(stack, 0);
  }

  private observe(stack: ItemStack, depth: number): CrownItemObservation {
    if (depth > 1) throw new Error('Nested Crown containers are not supported');
    const durability = stack.getComponent('minecraft:durability') as ItemDurabilityComponent | undefined;
    const enchantable = stack.getComponent('minecraft:enchantable') as ItemEnchantableComponent | undefined;
    const potion = stack.getComponent('minecraft:potion') as ItemPotionComponent | undefined;
    const inventory = stack.getComponent('minecraft:inventory') as ItemInventoryComponent | undefined;
    if (/^minecraft:(diamond_pickaxe|fishing_rod|bow|diamond_boots|trident|wolf_armor|diamond_helmet|diamond_sword)$/.test(stack.typeId) && !durability) {
      throw new Error('Crown equipment durability could not be verified');
    }
    const enchantments: Record<string, number> = {};
    for (const enchantment of enchantable?.getEnchantments() ?? []) {
      const id = unprefixed(enchantment.type.id);
      if (id in enchantments) throw new Error('Duplicate observed enchantment');
      enchantments[id] = enchantment.level;
    }
    let unexpectedMetadata = !!stack.nameTag || stack.getLore().length !== 0 || stack.getDynamicPropertyIds().length !== 0;
    let verifiedPotion: 'weakness' | undefined;
    if (potion) {
      const standard = (Potions as any).getEffectType?.('minecraft:weakness') ?? (Potions as any).getEffectType?.('weakness');
      const effId = unprefixed(potion.potionEffectType.id);
      const standardId = standard ? unprefixed(standard.id) : 'weakness';
      const delivId = unprefixed(potion.potionDeliveryType.id).toLowerCase();
      if (effId === standardId && ['splash', 'thrownsplash'].includes(delivId)) {
        if (standard && Number.isSafeInteger(standard.durationTicks) && standard.durationTicks > 0 && potion.potionEffectType.durationTicks === standard.durationTicks) {
          verifiedPotion = 'weakness';
        } else {
          unexpectedMetadata = true;
        }
      } else {
        unexpectedMetadata = true;
      }
    }
    const contents: CrownItemObservation[] | undefined = inventory ? [] : undefined;
    if (inventory) {
      if (stack.typeId !== 'minecraft:bundle') throw new Error('Unexpected Crown item container');
      if (!Number.isInteger(inventory.container.size) || inventory.container.size < 0 || inventory.container.size > 64) {
        throw new Error('Unrecognized Crown bundle capacity');
      }
      for (let slot = 0; slot < inventory.container.size; slot++) {
        const item = inventory.container.getItem(slot);
        if (item) contents!.push(this.observe(item, depth + 1));
      }
    }
    return { typeId: stack.typeId, amount: stack.amount, damage: durability?.damage ?? 0,
      enchantments, potion: verifiedPotion, unexpectedMetadata, contents };
  }
}

export function prepareMinecraftCrownReward(day: number): readonly ItemStack[] {
  return prepareCrownReward(day, new MinecraftCrownItemFactory());
}
