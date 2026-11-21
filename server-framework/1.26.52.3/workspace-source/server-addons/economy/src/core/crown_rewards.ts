import { CROWN_LOTS, CrownItem } from './auction_calendar.js';

/** A native adapter must report observed item data, rather than echo requested data. */
export interface CrownItemObservation {
  typeId: string;
  amount: number;
  damage: number;
  enchantments: Readonly<Record<string, number>>;
  potion?: 'weakness';
  contents?: readonly CrownItemObservation[];
  unexpectedMetadata: boolean;
}

export interface CrownItemFactory<T> {
  create(spec: CrownItem): T;
  packBundle(items: readonly T[]): T;
  inspect(item: T): CrownItemObservation;
}

function sameEnchantments(a: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>): boolean {
  const keys = Object.keys(a).sort();
  return keys.length === Object.keys(b).length && keys.every(key => a[key] === b[key]);
}

function verifyItem(observed: CrownItemObservation, expected: CrownItem): void {
  if (observed.typeId !== expected.typeId || observed.amount !== expected.amount ||
      observed.damage !== 0 || observed.unexpectedMetadata || observed.potion !== expected.potion ||
      !sameEnchantments(observed.enchantments, expected.enchantments ?? {}) ||
      (observed.contents !== undefined && observed.contents.length !== 0)) {
    throw new Error(`Crown reward does not match the approved item: ${expected.typeId}`);
  }
}

/** Construct and verify the entire lot before starting a persisted delivery intent.
 * Unsupported bundles/potions fail here; they never silently become loose items
 * or ordinary water bottles. This function performs no inventory writes.
 */
export function prepareCrownReward<T>(day: number, factory: CrownItemFactory<T>): readonly T[] {
  if (!Number.isInteger(day) || day < 1 || day > CROWN_LOTS.length) throw new Error('Invalid Crown lot day');
  const lot = CROWN_LOTS[day - 1];
  const items = lot.items.map(spec => {
    const result = factory.create(spec);
    verifyItem(factory.inspect(result), spec);
    return result;
  });
  if (lot.delivery === 'ITEMS') return items;

  const bundle = factory.packBundle(items);
  const observed = factory.inspect(bundle);
  if (observed.typeId !== 'minecraft:bundle' || observed.amount !== 1 || observed.damage !== 0 ||
      observed.unexpectedMetadata || observed.potion !== undefined ||
      Object.keys(observed.enchantments).length !== 0 || !observed.contents ||
      observed.contents.length !== lot.items.length) throw new Error('Crown bundle could not be verified');

  // Container order may change when the game merges or reorders its stacks.
  const remaining = [...observed.contents];
  for (const expected of lot.items) {
    const index = remaining.findIndex(candidate => {
      try { verifyItem(candidate, expected); return true; } catch { return false; }
    });
    if (index < 0) throw new Error('Crown bundle contents do not match the approved lot');
    remaining.splice(index, 1);
  }
  return [bundle];
}
