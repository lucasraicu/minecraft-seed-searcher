export const faults = { opaqueBundle: false, truncateBundle: false, loseContentsOnClone: false, wrongPotion: false, extendedPotion: false, rejectEnchantment: false };
export function reset() { for (const key of Object.keys(faults)) (faults as any)[key] = false; }
export const EnchantmentTypes = { get: (id: string) => ({ id: `minecraft:${id}` }) };
export const Potions = {
  getEffectType: () => ({ id: 'minecraft:weakness', durationTicks: 1800 }),
  resolve: () => { const stack = new ItemStack('minecraft:splash_potion', 1); stack.potion = true; return stack; },
};
export class ItemStack {
  damage = 0; nameTag?: string; potion = false;
  enchantments: any[] = []; contents: ItemStack[] = [];
  constructor(public typeId: string, public amount = 1) {}
  getLore() { return []; }
  getDynamicPropertyIds() { return []; }
  getComponent(id: string): any {
    if (id === 'minecraft:durability') return { damage: this.damage };
    if (id === 'minecraft:enchantable') return { getEnchantments: () => this.enchantments,
      addEnchantment: (value: any) => { if (faults.rejectEnchantment) throw new Error('Incompatible enchantment'); this.enchantments.push(value); } };
    if (id === 'minecraft:potion' && this.potion) return {
      potionEffectType: { id: faults.wrongPotion ? 'minecraft:poison' : 'minecraft:weakness', durationTicks: faults.extendedPotion ? 4800 : 1800 },
      potionDeliveryType: { id: 'minecraft:splash' },
    };
    if (id === 'minecraft:inventory' && this.typeId === 'minecraft:bundle' && !faults.opaqueBundle) {
      const self = this;
      return { container: { get size() { return self.contents.length; },
        addItem: (item: ItemStack) => { if (!faults.truncateBundle) self.contents.push(item.clone()); return undefined; },
        getItem: (slot: number) => self.contents[slot]?.clone() } };
    }
    return undefined;
  }
  clone() {
    const clone = new ItemStack(this.typeId, this.amount);
    clone.damage = this.damage; clone.nameTag = this.nameTag; clone.potion = this.potion;
    clone.enchantments = this.enchantments.map(value => ({ type: { ...value.type }, level: value.level }));
    if (!faults.loseContentsOnClone) clone.contents = this.contents.map(item => item.clone());
    return clone;
  }
}
