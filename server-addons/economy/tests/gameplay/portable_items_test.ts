import { test } from "node:test";
import assert from "node:assert/strict";
import { EquipmentSlot, ItemLockMode, ItemStack } from "@minecraft/server";
import { ensurePlayerPortableItems, protectPortableItem, protectPlayerPortableItems } from "../../src/gameplay/portable_items.js";

test("all three access items are undroppable and retained on death, without a slot lock", () => {
  for (const type of ["economy:bank_card", "ba:advancements_book", "effect99:key"]) {
    const item = new ItemStack(type);
    assert.equal(protectPortableItem(item), true);
    assert.equal(item.lockMode, ItemLockMode.inventory);
    assert.equal(item.keepOnDeath, true);
    assert.equal(protectPortableItem(item), false);
  }
  const ordinary = new ItemStack("minecraft:diamond");
  assert.equal(protectPortableItem(ordinary), false);
  assert.equal(ordinary.lockMode, ItemLockMode.none);
  assert.equal(protectPortableItem(undefined), false);
});

test("existing cards/books in any inventory slot or offhand are upgraded in place", () => {
  const slots = new Map([[0, new ItemStack("minecraft:diamond")], [35, new ItemStack("ba:advancements_book")]]);
  let offhand = new ItemStack("economy:bank_card");
  let writes = 0;
  const inventory = { size: 36, getItem: (slot: number) => slots.get(slot), setItem: (slot: number, item: any) => { slots.set(slot, item); writes++; } };
  const equipment = {
    getEquipment: (slot: EquipmentSlot) => { assert.equal(slot, EquipmentSlot.Offhand); return offhand; },
    setEquipment: (_slot: EquipmentSlot, item: any) => { offhand = item; writes++; },
  };
  const player = { isValid: true, getComponent: (name: string) => name === "minecraft:inventory" ? { container: inventory } : equipment };
  protectPlayerPortableItems(player as any);
  assert.equal(writes, 2);
  assert.equal(slots.get(35)?.keepOnDeath, true);
  assert.equal(offhand.lockMode, ItemLockMode.inventory);
  assert.equal(slots.get(0)?.lockMode, ItemLockMode.none);
  protectPlayerPortableItems(player as any);
  assert.equal(writes, 2, "already protected items must not cause repeated inventory changes");
});

function issuanceFixture(size = 6) {
  const slots = new Map<number, ItemStack>();
  let offhand: ItemStack | undefined;
  let writes = 0;
  const inventory = { size, getItem: (slot: number) => slots.get(slot), setItem: (slot: number, item: ItemStack) => { slots.set(slot, item); writes++; } };
  const player = { isValid: true, getComponent: (name: string) => name === "minecraft:inventory" ? { container: inventory } : { getEquipment: () => offhand } };
  return { slots, player, offhand: (item: ItemStack) => { offhand = item; }, writes: () => writes };
}

test("missing access items are issued protected once without replacing ordinary inventory", () => {
  const f = issuanceFixture();
  f.slots.set(0, new ItemStack("minecraft:diamond", 32));
  ensurePlayerPortableItems(f.player as any);
  assert.equal(f.writes(), 3);
  for (const type of ["economy:bank_card", "ba:advancements_book", "effect99:key"]) {
    const item = [...f.slots.values()].find(item => item.typeId === type);
    assert.equal(item?.lockMode, ItemLockMode.inventory);
    assert.equal(item?.keepOnDeath, true);
  }
  assert.equal(f.slots.get(0)?.amount, 32);
  ensurePlayerPortableItems(f.player as any);
  assert.equal(f.writes(), 3, "refresh must not issue duplicates");
});

test("offhand access item counts as present and existing grave key lore is preserved", () => {
  const f = issuanceFixture();
  const key = new ItemStack("effect99:key");
  const lore = ["Existing death coordinates"];
  Object.assign(key, { getLore: () => lore });
  f.slots.set(5, key);
  f.offhand(new ItemStack("economy:bank_card"));
  ensurePlayerPortableItems(f.player as any);
  assert.equal(f.writes(), 1);
  assert.equal(f.slots.get(5), key);
  assert.deepEqual((f.slots.get(5) as any).getLore(), ["Existing death coordinates"]);
  assert.equal([...f.slots.values()].some(item => item.typeId === "economy:bank_card"), false);
});

test("full inventory waits and replenishes each missing item as slots become free", () => {
  const f = issuanceFixture(3);
  for (let slot = 0; slot < 3; slot++) f.slots.set(slot, new ItemStack("minecraft:stone", 64));
  ensurePlayerPortableItems(f.player as any);
  assert.equal(f.writes(), 0);
  for (let slot = 0; slot < 3; slot++) {
    f.slots.delete(slot);
    ensurePlayerPortableItems(f.player as any);
    assert.equal(f.writes(), slot + 1);
  }
  assert.equal(new Set([...f.slots.values()].map(item => item.typeId)).size, 3);
  f.slots.delete(1);
  ensurePlayerPortableItems(f.player as any);
  assert.equal(f.slots.get(1)?.typeId, "ba:advancements_book");
});

test("disconnected players and missing inventory are safe to retry", () => {
  ensurePlayerPortableItems({ isValid: false, getComponent: () => { throw new Error("Disconnected"); } } as any);
  ensurePlayerPortableItems({ isValid: true, getComponent: () => undefined } as any);
});
