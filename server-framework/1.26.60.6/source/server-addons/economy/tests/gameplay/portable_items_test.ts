import { test } from "node:test";
import assert from "node:assert/strict";
import { EquipmentSlot, ItemLockMode, ItemStack, PlayerPermissionLevel, system, world } from "@minecraft/server";
import { clearPortableIssuance, deliverProtectedServerCard, ensurePlayerPortableItems, installPortableItemProtection, protectPortableItem, protectPlayerPortableItems } from "../../src/gameplay/portable_items.js";

test("all four access items are undroppable and retained on death, without a slot lock", () => {
  for (const type of ["economy:bank_card", "ba:advancements_book", "effect99:key", "economy:rules_guide"]) {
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
  let cursor: ItemStack | undefined;
  const records = new Map<string, true>();
  let writes = 0;
  const inventory = { size, getItem: (slot: number) => slots.get(slot), setItem: (slot: number, item: ItemStack) => { slots.set(slot, item); writes++; } };
  const player = { id: "target", name: "Target", isValid: true,
    getDynamicProperty: (key: string) => records.get(key),
    setDynamicProperty: (key: string, value?: true) => { if (value) records.set(key,value); else records.delete(key); },
    getComponent: (name: string) => name === "minecraft:inventory" ? { container: inventory } :
      name === "minecraft:cursor_inventory" ? { item: cursor } : { getEquipment: () => offhand } };
  return { slots, player, records, offhand: (item: ItemStack) => { offhand = item; },
    cursor: (item?: ItemStack) => { cursor = item; }, writes: () => writes };
}

test("missing access items are issued protected once without replacing ordinary inventory", () => {
  const f = issuanceFixture();
  f.slots.set(0, new ItemStack("minecraft:diamond", 32));
  ensurePlayerPortableItems(f.player as any);
  assert.equal(f.writes(), 4);
  for (const type of ["economy:bank_card", "ba:advancements_book", "effect99:key", "economy:rules_guide"]) {
    const item = [...f.slots.values()].find(item => item.typeId === type);
    assert.equal(item?.lockMode, ItemLockMode.inventory);
    assert.equal(item?.keepOnDeath, true);
  }
  assert.equal(f.slots.get(0)?.amount, 32);
  ensurePlayerPortableItems(f.player as any);
  assert.equal(f.writes(), 4, "refresh must not issue duplicates");
});

test("offhand access item counts as present and existing grave key lore is preserved", () => {
  const f = issuanceFixture();
  const key = new ItemStack("effect99:key");
  const lore = ["Existing death coordinates"];
  Object.assign(key, { getLore: () => lore });
  f.slots.set(5, key);
  f.offhand(new ItemStack("economy:bank_card"));
  ensurePlayerPortableItems(f.player as any);
  assert.equal(f.writes(), 2);
  assert.equal(f.slots.get(5), key);
  assert.deepEqual((f.slots.get(5) as any).getLore(), ["Existing death coordinates"]);
  assert.equal([...f.slots.values()].some(item => item.typeId === "economy:bank_card"), false);
  assert.equal([...f.slots.values()].some(item => item.typeId === "economy:rules_guide"), true);
});

test("full inventory leaves initial issuance pending but refuses a replacement", () => {
  const f = issuanceFixture(4);
  for (let slot = 0; slot < 4; slot++) f.slots.set(slot, new ItemStack("minecraft:stone", 64));
  ensurePlayerPortableItems(f.player as any);
  assert.equal(f.writes(), 0);
  for (let slot = 0; slot < 4; slot++) {
    f.slots.delete(slot);
    ensurePlayerPortableItems(f.player as any);
    assert.equal(f.writes(), slot + 1);
  }
  assert.equal(new Set([...f.slots.values()].map(item => item.typeId)).size, 4);
  f.slots.delete(1);
  ensurePlayerPortableItems(f.player as any);
  assert.equal(f.slots.get(1), undefined);
});

test("cursor presence delays issuance, then a verified slot completes a lost record after restart", () => {
  const f = issuanceFixture();
  const type = "economy:rules_guide", key = "economy:portable_issued_economy_rules_guide";
  const guide = new ItemStack(type);
  protectPortableItem(guide);
  f.cursor(guide);
  ensurePlayerPortableItems(f.player as any);
  assert.equal(f.writes(),3);
  assert.equal(f.records.has(key),false);
  f.cursor();
  const write = f.player.setDynamicProperty;
  f.player.setDynamicProperty = (name,value) => {
    if (name === key) throw Error("Interrupted after slot write");
    write(name,value);
  };
  ensurePlayerPortableItems(f.player as any);
  assert.equal(f.writes(),4);
  assert.equal(f.records.has(key),false);
  const reopened = { ...f.player, setDynamicProperty: write };
  ensurePlayerPortableItems(reopened as any);
  assert.equal(f.writes(),4);
  assert.equal(f.records.has(key),true);
  assert.equal([...f.slots.values()].filter(item=>item.typeId===type).length,1);
});

test("only an operator can clear one issuance and the attempt and result are audited", () => {
  const f = issuanceFixture();
  ensurePlayerPortableItems(f.player as any);
  const slot = [...f.slots].find(([,item])=>item.typeId==="economy:rules_guide")![0];
  f.slots.delete(slot);
  const operator={ id:"operator",name:"Operator",isValid:true,playerPermissionLevel:PlayerPermissionLevel.Member };
  assert.throws(()=>clearPortableIssuance(operator as any,f.player as any,"economy:rules_guide"),/Operator/);
  operator.playerPermissionLevel=PlayerPermissionLevel.Operator;
  assert.equal(clearPortableIssuance(operator as any,f.player as any,"economy:rules_guide"),true);
  assert.equal(clearPortableIssuance(operator as any,f.player as any,"economy:rules_guide"),false);
  const audit=JSON.parse(world.getDynamicProperty("bank:op_audit_records") as string);
  assert.deepEqual(audit.map((row:{status:string})=>row.status),["ATTEMPTED","COMMITTED"]);
  ensurePlayerPortableItems(f.player as any);
  assert.equal(f.records.size,4);
  assert.equal(f.writes(),5);
});

test("disconnected players and missing inventory are safe to retry", () => {
  ensurePlayerPortableItems({ isValid: false, getComponent: () => { throw new Error("Disconnected"); } } as any);
  ensurePlayerPortableItems({ isValid: true, getComponent: () => undefined } as any);
});


test("native event subscription coalesces join and respawn and recovers free-slot and offhand updates", () => {
  const original = { run: system.run, interval: system.runInterval, players: world.getAllPlayers };
  const scheduled: Function[] = [];
  let fallback: Function | undefined;
  const f = issuanceFixture(3);
  const originalComponent = f.player.getComponent;
  const slotsRead = new Map<string, number>();
  let offhand = new ItemStack("economy:bank_card");
  const player = Object.assign(f.player, { id: "avatar", name: "Rowan", getComponent(name: string) {
    if (name === "minecraft:inventory") {
      slotsRead.set(player.id, (slotsRead.get(player.id) ?? 0) + 1);
      return originalComponent(name);
    }
    return { getEquipment: () => offhand, setEquipment: (_slot: EquipmentSlot, item: ItemStack) => { offhand = item; } };
  }});
  let current = [player];
  const scans = () => slotsRead.get(player.id) ?? 0;
  const spawn = () => (world.afterEvents.playerSpawn as any).listeners.forEach((callback: Function) => callback({ player }));
  const change = () => (world.afterEvents.playerInventoryItemChange as any).listeners.forEach((callback: Function) => callback({ player }));
  let uninstall: (() => void) | undefined;
  try {
    system.run = ((fn: Function) => { scheduled.push(fn); }) as typeof system.run;
    system.runInterval = ((fn: Function) => { fallback = fn; return 1; }) as typeof system.runInterval;
    world.getAllPlayers = () => current as any;
    for (let slot = 0; slot < 3; slot++) f.slots.set(slot, new ItemStack("minecraft:stone"));
    uninstall = installPortableItemProtection();
    spawn();
    for (let i = 0; i < 8; i++) change();
    assert.equal(scheduled.length, 1);
    scheduled.shift()!();
    assert.equal(scans(), 1);
    assert.equal(f.writes(), 0);
    assert.equal(offhand.keepOnDeath, true);

    f.slots.delete(1);
    spawn();
    change();
    scheduled.shift()!();
    assert.equal(scans(), 2);
    assert.equal(f.slots.get(1)?.typeId, "ba:advancements_book");
    assert.equal(f.slots.get(1)?.keepOnDeath, true);

    system.run = (() => { throw Error("event scheduling unavailable"); }) as typeof system.run;
    offhand = new ItemStack("effect99:key");
    change();
    fallback!();
    assert.equal(scans(), 3);
    assert.equal(offhand.lockMode, ItemLockMode.inventory);
    assert.equal(f.writes(), 1);
    current = [];
    player.isValid = false;
    fallback!();
    assert.equal(scans(), 3);
  } finally {
    uninstall?.();
    system.run = original.run;
    system.runInterval = original.interval;
    world.getAllPlayers = original.players;
  }
});

test("teller delivery shares the cursor guard and durable record", () => {
  const f = issuanceFixture();
  f.cursor(new ItemStack("economy:bank_card"));
  assert.equal(deliverProtectedServerCard(f.player as any), "PRESENT");
  assert.equal(f.writes(), 0);
  f.cursor();
  assert.equal(deliverProtectedServerCard(f.player as any), "ISSUED");
  assert.equal(f.writes(), 1);
  f.slots.delete(0);
  assert.equal(deliverProtectedServerCard(f.player as any), "REFUSED");
  assert.equal(f.writes(), 1);
});

test("a protection scan reads inventory capacity once and still visits and upgrades every slot", () => {
  const slots = new Map([[3, new ItemStack("economy:bank_card")], [35, new ItemStack("effect99:key")], [0, new ItemStack("minecraft:dirt", 8)]]);
  let sizeReads = 0, slotReads = 0, writes = 0;
  const inventory = {
    get size() { sizeReads++; return 36; },
    getItem: (slot: number) => { slotReads++; return slots.get(slot); },
    setItem: (slot: number, item: any) => { slots.set(slot, item); writes++; },
  };
  const player = { isValid: true, getComponent: (name: string) => name === "minecraft:inventory" ? { container: inventory } : { getEquipment: () => undefined } };
  protectPlayerPortableItems(player as any);
  assert.equal(sizeReads, 1, "capacity is read once per scan instead of once per slot");
  assert.equal(slotReads, 36, "every slot is still visited");
  assert.equal(writes, 2);
  assert.equal(slots.get(3)?.keepOnDeath, true);
  assert.equal(slots.get(35)?.keepOnDeath, true);
  assert.equal(slots.get(0)?.keepOnDeath, false);
});
