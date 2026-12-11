import { test } from "node:test";
import assert from "node:assert/strict";
import { ScriptEventSource, system, world } from "@minecraft/server";
import { refreshWealthHud, installWealthHud, HUD_NOTICE_EVENT, HUD_DIRECTION_EVENT, HUD_STACK_READY_EVENT, HUD_STACK_READY_TICKS,
  setHudDirection, clearHudDirection, resetHudDirectionsForTests, setWealthHudVisible,
  WEALTH_HUD_ANCHOR, BOUNTY_HUD_ANCHOR, GRAVE_HUD_ANCHOR } from "../../src/gameplay/wealth_hud.js";

function fixture() {
  const text: string[] = [];
  let coins = 1250, pendingCoins = 300, currentStreak = 5;
  let item: string | undefined;
  const properties = new Map<string, unknown>([["bedrock_econ:account_id", "account-id"]]);
  const player = { id: "hud_player", isValid: true, selectedSlotIndex: 0,
    getComponent: () => ({ container: { getItem: () => item ? {typeId: item} : undefined } }),
    getDynamicProperty: (key: string) => properties.get(key),
    setDynamicProperty: (key: string, value: unknown) => properties.set(key, value),
    onScreenDisplay: { setActionBar: (value: string) => text.push(value) } };
  const platform = { account: () => { throw new Error("HUD must never create or commit an account"); },
    services: { gateway: { read: (key: string) => {
      assert.equal(key, "combat:profile:account-id");
      return { streak: { currentStreak } };
    } } },
    engine: { getBalance: (id: string) => {
      assert.equal(id, "account-id");
      return { ok: true, value: { coins, pendingCoins } };
    } } };
  return { player, platform, text, setItem: (value?: string) => { item = value; }, collect: () => { coins += pendingCoins; pendingCoins = 0; currentStreak++; } };
}

test("HUD shows available coins and pending separately and reads fresh values after collection", () => {
  const f = fixture();
  refreshWealthHud(f.player as any, f.platform as any);
  assert.match(f.text[0], /Coins:.*1,250.*Pending:.*300.*Kill Streak:.*5/);
  f.collect();
  refreshWealthHud(f.player as any, f.platform as any);
  assert.match(f.text[1], /Coins:.*1,550.*Pending:.*0.*Kill Streak:.*6/);
});

test("HUD yields to server notices, ignores forged/invalid holds, and resumes afterward", () => {
  const f = fixture();
  const originalPlayers = world.getAllPlayers, originalInterval = system.runInterval;
  let tick = () => {};
  (world as any).getAllPlayers = () => [f.player];
  (system as any).runInterval = (fn: () => void, ticks: number) => { if (ticks === 40) tick = fn; return 0; };
  (system as any).currentTick = 0;
  try {
    installWealthHud(f.platform as any);
    const callback = (system.afterEvents.scriptEventReceive as any).listeners.at(-1);
    const notice = (sourceType: any, ticks: any) => callback({ id: HUD_NOTICE_EVENT, sourceType, message: JSON.stringify({ player: f.player.id, ticks }) });
    notice(ScriptEventSource.Entity, 80); tick();
    assert.equal(f.text.length, 1);
    notice(ScriptEventSource.Server, 1000); tick();
    assert.equal(f.text.length, 2);
    notice(ScriptEventSource.Server, 80); tick();
    assert.equal(f.text.length, 2);
    (system as any).currentTick = 80; tick();
    assert.equal(f.text.length, 3);
    (system as any).currentTick = 100;
    notice(ScriptEventSource.Server, 80);
    (world as any).getAllPlayers = () => []; tick();
    (world as any).getAllPlayers = () => [f.player]; tick();
    assert.equal(f.text.length, 4, "disconnect removes old holds");
  } finally {
    world.getAllPlayers = originalPlayers;
    system.runInterval = originalInterval;
  }
});

function stackFixture() {
  resetHudDirectionsForTests();
  const f = fixture();
  const original = { players: world.getAllPlayers, interval: system.runInterval, send: (system as any).sendScriptEvent };
  const events = world.afterEvents as any, originalHotbar = events.playerHotbarSelectedSlotChange, originalInventory = events.playerInventoryItemChange;
  const intervals = new Map<number, () => void>(), sent: string[] = [];
  let selected: (event: any) => void = () => {};
  let changed: (event: any) => void = () => {};
  events.playerInventoryItemChange = { subscribe: (fn: typeof changed) => { changed = fn; } };
  events.playerHotbarSelectedSlotChange = { subscribe: (fn: typeof selected) => { selected = fn; } };
  (world as any).getAllPlayers = () => [f.player];
  (system as any).runInterval = (fn: () => void, ticks: number) => { intervals.set(ticks, fn); return 0; };
  (system as any).sendScriptEvent = (id: string) => { sent.push(id); };
  (system as any).currentTick = 0;
  installWealthHud(f.platform as any);
  const receive = (system.afterEvents.scriptEventReceive as any).listeners.at(-1);
  const script = (id: string, message: object, sourceType = ScriptEventSource.Server) =>
    receive({ id, sourceType, message: JSON.stringify(message) });
  const tick = () => intervals.get(40)!();
  const select = (typeId: string | undefined, newSlotSelected = 2) => {
    f.setItem(typeId);
    f.player.selectedSlotIndex = newSlotSelected;
    selected({ player: f.player, itemStack: typeId ? { typeId } : undefined, previousSlotSelected: 0, newSlotSelected });
  };
  const replaceSelected = (typeId?: string) => {
    f.setItem(typeId);
    changed({ player: f.player, inventoryType: "Hotbar", slot: f.player.selectedSlotIndex, itemStack: typeId ? {typeId} : undefined, beforeItemStack: {typeId: "effect99:key"} });
  };
  const restore = () => {
    world.getAllPlayers = original.players; system.runInterval = original.interval;
    (system as any).sendScriptEvent = original.send; events.playerHotbarSelectedSlotChange = originalHotbar; events.playerInventoryItemChange = originalInventory;
    resetHudDirectionsForTests();
  };
  return { ...f, intervals, sent, script, tick, select, replaceSelected, restore };
}
const GRAVE = { player: "hud_player", source: "grave", text: "§pUnclaimed grave: §c12, 64, -8\n§7Block distance: §f40", ticks: 30 };

test("stacked HUD: balance row on top, grave directions below it, and no hide when a protected item is selected", () => {
  const f = stackFixture();
  try {
    f.tick();
    assert.match(f.text.at(-1)!, /Kill Streak:/);
    assert.doesNotMatch(f.text.at(-1)!, /\n/);
    for (const item of ["economy:bank_card", "ba:advancements_book", "economy:rules_guide"]) f.select(item);
    assert.ok(!f.text.includes(""), "the three-second hide is gone: the balance line is never blanked");
    f.select("effect99:key");
    f.script(HUD_DIRECTION_EVENT, GRAVE);
    const [balance, ...rest] = f.text.at(-1)!.split("\n");
    assert.match(balance, /Coins:.*Pending:.*Kill Streak:/);
    assert.equal(rest.join("\n"), "§r§pUnclaimed grave: §c12, 64, -8\n§7Block distance: §f40\n§r§7Grave Key");
  } finally { f.restore(); }
});

test("stacked HUD: switching away from the Grave Key clears its directions at once and the bounty row returns", () => {
  const f = stackFixture();
  try {
    f.tick();
    setHudDirection("hud_player", "bounty", "Hunt ↗  ~250 blocks · 12s old", 60);
    assert.match(f.text.at(-1)!, /\n§rHunt ↗  ~250 blocks · 12s old$/);
    f.select("effect99:key");
    f.script(HUD_DIRECTION_EVENT, GRAVE);
    assert.match(f.text.at(-1)!, /Block distance/, "the Grave Key takes priority over bounty directions");
    const writes = f.text.length;
    setHudDirection("hud_player", "bounty", "Hunt ↑  ~200 blocks · 1s old", 60);
    assert.equal(f.text.length, writes, "a lower-priority row does not redraw over the grave");
    f.select("economy:rules_guide");
    assert.match(f.text.at(-1)!, /\n§rHunt ↑  ~200 blocks · 1s old$/, "grave cleared on the switch itself, bounty restored");
    assert.doesNotMatch(f.text.at(-1)!, /grave/i);
    clearHudDirection("hud_player", "bounty");
    assert.doesNotMatch(f.text.at(-1)!, /Hunt/);
  } finally { f.restore(); }
});

test("stacked HUD: urgent notices own the whole bar, rows expire, and forged or malformed rows are ignored", () => {
  const f = stackFixture();
  try {
    f.tick();
    f.select("effect99:key");
    f.script(HUD_NOTICE_EVENT, { player: "hud_player", ticks: 80, priority: "critical", source: "worldborder" });
    const writes = f.text.length;
    f.script(HUD_DIRECTION_EVENT, GRAVE);
    f.tick();
    assert.equal(f.text.length, writes, "a critical notice is never overwritten by the stack");
    f.script(HUD_NOTICE_EVENT, { player: "hud_player", release: true, source: "worldborder" });
    assert.match(f.text.at(-1)!, /Block distance/, "release hands the bar back to the stack at once");
    (system as any).currentTick = 31; f.tick();
    assert.doesNotMatch(f.text.at(-1)!, /Block distance/, "an unrefreshed grave direction expires");
    const before = f.text.length;
    f.script(HUD_DIRECTION_EVENT, GRAVE, ScriptEventSource.Entity);
    f.script(HUD_DIRECTION_EVENT, { ...GRAVE, source: "bounty" });
    f.script(HUD_DIRECTION_EVENT, { ...GRAVE, ticks: 1000 });
    f.script(HUD_DIRECTION_EVENT, { ...GRAVE, text: "x".repeat(161) });
    f.script(HUD_DIRECTION_EVENT, { ...GRAVE, text: "a\nb\nc" });
    f.script(HUD_DIRECTION_EVENT, { ...GRAVE, player: "someone_else" });
    assert.equal(f.text.length, before);
    f.script(HUD_DIRECTION_EVENT, GRAVE);
    f.setItem(undefined);
    f.script(HUD_DIRECTION_EVENT, { player: "hud_player", source: "grave", clear: true });
    assert.doesNotMatch(f.text.at(-1)!, /\n/, "an explicit clear from the Gravestones pack");
  } finally { f.restore(); }
});

test("stacked HUD announces itself so the Gravestones pack routes directions here", () => {
  const f = stackFixture();
  try {
    f.intervals.get(HUD_STACK_READY_TICKS)!();
    assert.deepEqual(f.sent, [HUD_STACK_READY_EVENT]);
  } finally { f.restore(); }
});

test("HUD opt-out keeps item names and directions, yields to notices, and survives a script reload", () => {
  const f = stackFixture();
  try {
    f.tick();
    setWealthHudVisible(f.player as any, f.platform as any, false);
    assert.equal(f.text.at(-1), "");
    const emptyWrites = f.text.length;
    f.tick();
    assert.equal(f.text.length, emptyWrites, "an empty HUD does not keep writing over the action bar");

    setHudDirection(f.player.id, "bounty", "Hunt ↗", 60);
    for (const [type, name] of [["economy:bank_card", "Server Card"], ["ba:advancements_book", "Book of Advancements"], ["economy:rules_guide", "Rules Guide"]]) {
      f.select(type);
      assert.equal(f.text.at(-1), BOUNTY_HUD_ANCHOR + "§7" + name + "\n§rHunt ↗");
    }
    f.select("effect99:key");
    f.script(HUD_DIRECTION_EVENT, GRAVE);
    assert.equal(f.text.at(-1), GRAVE_HUD_ANCHOR + "§pUnclaimed grave: §c12, 64, -8\n§7Block distance: §f40\n§r§7Grave Key");

    f.script(HUD_NOTICE_EVENT, { player: f.player.id, ticks: 80, priority: "critical", source: "arena" });
    const noticeWrites = f.text.length;
    setWealthHudVisible(f.player as any, f.platform as any, true);
    f.tick();
    assert.equal(f.text.length, noticeWrites);
    f.script(HUD_NOTICE_EVENT, { player: f.player.id, release: true, source: "arena" });
    assert.match(f.text.at(-1)!, /Coins:.*Pending:.*Kill Streak:/);

    f.select(undefined);
    clearHudDirection(f.player.id, "bounty");
    setWealthHudVisible(f.player as any, f.platform as any, false);
    resetHudDirectionsForTests();
    const reloadWrites = f.text.length;
    assert.equal(refreshWealthHud(f.player as any, f.platform as any), false);
    assert.equal(f.text.length, reloadWrites);
    setWealthHudVisible(f.player as any, f.platform as any, true);
    assert.match(f.text.at(-1)!, /Coins:.*Pending:.*Kill Streak:/);
  } finally { f.restore(); }
});

test("every protected slot and ordinary or empty slots restore the right row after rapid switching", () => {
  const f = stackFixture();
  try {
    f.tick();
    const otherSlots = ["economy:bank_card", "ba:advancements_book", "economy:rules_guide", "minecraft:stick", undefined];
    for (const tracking of [false, true]) {
      if (tracking) setHudDirection(f.player.id, "bounty", "Hunt ↗  ~250 blocks · 12s old", 40);
      for (const [index, item] of otherSlots.entries()) {
        f.select(item, index + 1);
        f.select("effect99:key", 0);
        f.script(HUD_DIRECTION_EVENT, GRAVE);
        assert.match(f.text.at(-1)!, /Block distance/);
        // A delayed clear from an earlier switch cannot clear the newly selected key.
        f.script(HUD_DIRECTION_EVENT, {player: f.player.id, source: "grave", clear: true});
        assert.match(f.text.at(-1)!, /Block distance/);
        f.select(item, index + 1);
        f.script(HUD_DIRECTION_EVENT, GRAVE);
        const current = f.text.at(-1)!;
        assert.match(current, /Coins:.*Pending:.*Kill Streak:/);
        assert.doesNotMatch(current, /Block distance/);
        assert.equal(current.includes("Hunt"), tracking);
      }
    }
    f.select("effect99:key", 0);
    f.script(HUD_DIRECTION_EVENT, GRAVE);
    f.replaceSelected("economy:rules_guide");
    assert.match(f.text.at(-1)!, /Hunt/);
    assert.doesNotMatch(f.text.at(-1)!, /Block distance/);
    assert.ok(f.text.every(text => text.length > 0));
  } finally { f.restore(); }
});

test("switches under an urgent notice keep the notice, then restore the current bounty status", () => {
  const f = stackFixture();
  try {
    f.tick();
    f.select("effect99:key");
    f.script(HUD_DIRECTION_EVENT, GRAVE);
    f.script(HUD_NOTICE_EVENT, { player: f.player.id, ticks: 80, priority: "critical", source: "arena" });
    const before = f.text.length;
    setHudDirection(f.player.id, "bounty", "Hunt: target is offline", 40);
    f.select("ba:advancements_book");
    f.script(HUD_DIRECTION_EVENT, GRAVE);
    assert.equal(f.text.length, before);
    f.script(HUD_NOTICE_EVENT, { player: f.player.id, release: true, source: "arena" });
    assert.match(f.text.at(-1)!, /Coins:.*Pending:.*Kill Streak:.*\n§rHunt: target is offline/);
    assert.doesNotMatch(f.text.at(-1)!, /Block distance/);
  } finally { f.restore(); }
});

test("each protected name has one temporary row at the requested end of the stack", () => {
  const f = stackFixture();
  try {
    f.tick();
    setHudDirection(f.player.id, "bounty", "Hunt ↗", 100);
    for (const [type, name] of [["economy:bank_card","Server Card"], ["ba:advancements_book","Book of Advancements"], ["economy:rules_guide","Rules Guide"]]) {
      f.select(type);
      const [item,balance,directions] = f.text.at(-1)!.split("\n");
      assert.equal(item, BOUNTY_HUD_ANCHOR + "§7" + name);
      assert.match(balance, /Coins:/);
      assert.match(directions, /Hunt/);
    }
    f.select("effect99:key");
    f.script(HUD_DIRECTION_EVENT, GRAVE);
    assert.match(f.text.at(-1)!, /Block distance: §f40\n§r§7Grave Key$/);
    (system as any).currentTick = 41;
    f.tick();
    assert.doesNotMatch(f.text.at(-1)!, /Grave Key/);
    assert.match(f.text.at(-1)!, /Hunt/);
  } finally { f.restore(); }
});

test("protected label appearance and fade keep the same bottom anchor as the existing stack", () => {
  const f = stackFixture();
  try {
    for (const [tracking, prefix] of [[false, WEALTH_HUD_ANCHOR],[true, BOUNTY_HUD_ANCHOR]] as const) {
      (system as any).currentTick = 100;
      f.select(undefined);
      if (tracking) setHudDirection(f.player.id, "bounty", "Hunt ↗", 100);
      f.tick();
      const baseline = f.text.at(-1)!;
      assert.ok(baseline.startsWith(prefix));
      f.select("economy:rules_guide");
      assert.equal(f.text.at(-1)!, prefix + "§7Rules Guide\n§r" + baseline.slice(prefix.length));
      (system as any).currentTick = 141;
      f.tick();
      assert.equal(f.text.at(-1), baseline);
    }
    f.select("effect99:key");
    f.script(HUD_DIRECTION_EVENT, GRAVE);
    assert.ok(f.text.at(-1)!.startsWith(GRAVE_HUD_ANCHOR));
    assert.match(f.text.at(-1)!, /Grave Key$/);
  } finally { f.restore(); }
});
